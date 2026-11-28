'use strict';
const { randomBytes, createHash } = require('node:crypto');
const path = require('node:path');
const pug = require('pug');
const Cookies = require('cookies');
const { PrismaClient } = require('@prisma/client');
const util = require('./handler-util');
const { currentThemeKey } = require('../config');

const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const relativeTime = require('dayjs/plugin/relativeTime');
require('dayjs/locale/ja');
dayjs.locale('ja');
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(relativeTime);
dayjs.tz.setDefault('Asia/Tokyo');

const tokenLifetimeMs = 30 * 60 * 1000;
const maxBodyBytes = 64 * 1024;
const viewsPath = path.join(__dirname, '..', 'views');

async function readForm(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= maxBodyBytes) {
      chunks.push(chunk);
    }
  }
  if (bytes > maxBodyBytes) {
    const error = new Error('送信できるデータは64KiBまでです');
    error.statusCode = 413;
    throw error;
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function handleRedirectPosts(req, res) {
  res.writeHead(303, { Location: '/posts' });
  res.end();
}

function parsePostId(rawId) {
  const id = Number(rawId);
  if (!/^[1-9]\d*$/.test(rawId || '') || !Number.isSafeInteger(id) || id > 2147483647) {
    return null;
  }
  return id;
}

function createPostsHandler(prisma, { now = Date.now } = {}) {
  async function issueToken(user) {
    const value = randomBytes(32).toString('hex');
    const data = {
      tokenHash: createHash('sha256').update(value).digest('hex'),
      expiresAt: new Date(now() + tokenLifetimeMs)
    };
    await prisma.oneTimeToken.upsert({
      where: { user },
      create: { user, ...data },
      update: data
    });
    return value;
  }

  async function consumeToken(user, value) {
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) {
      return false;
    }
    // 別のFunctionインスタンスから同時送信されても、一度だけ消費できる。
    const result = await prisma.oneTimeToken.deleteMany({
      where: {
        user,
        tokenHash: createHash('sha256').update(value).digest('hex'),
        expiresAt: { gt: new Date(now()) }
      }
    });
    return result.count === 1;
  }

  function safelyHandle(handler) {
    return async (req, res, ...args) => {
      try {
        await handler(req, res, ...args);
      } catch (error) {
        if (error.statusCode === 413) {
          util.handlePayloadTooLarge(req, res);
        } else {
          util.handleServerError(req, res, error);
        }
      }
    };
  }

  async function handle(req, res) {
    if (req.method === 'GET') {
      const cookies = new Cookies(req, res);
      const currentTheme = cookies.get(currentThemeKey) === 'dark' ? 'dark' : 'light';
      cookies.set(currentThemeKey, currentTheme, { maxAge: 30 * 86400 * 1000 });
      const posts = await prisma.post.findMany({ orderBy: { id: 'asc' } });
      const displayPosts = posts.map(post => ({
        ...post,
        relativeCreatedAt: dayjs(post.createdAt).tz().fromNow(),
        absoluteCreatedAt: dayjs(post.createdAt).tz().format('YYYY年MM月DD日 HH時mm分ss秒')
      }));
      const html = pug.renderFile(path.join(viewsPath, 'posts.pug'), {
        currentTheme,
        posts: displayPosts,
        user: req.user,
        oneTimeToken: await issueToken(req.user)
      });
      // トークンを含むページがキャッシュされ、使用済みのフォームが復元されるのを防ぐ。
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(html);
      return;
    }
    if (req.method !== 'POST') {
      util.handleBadRequest(req, res);
      return;
    }

    const params = await readForm(req);
    if (!(await consumeToken(req.user, params.get('oneTimeToken')))) {
      util.handleBadRequest(req, res, 'フォームが無効です。ページを再読み込みしてください');
      return;
    }
    const content = params.get('content');
    if (!content || !content.trim()) {
      handleRedirectPosts(req, res);
      return;
    }
    await prisma.post.create({ data: { content, postedBy: req.user } });
    handleRedirectPosts(req, res);
  }

  async function renderEditForm(req, res, post, errorMessage = '', statusCode = 200) {
    const cookies = new Cookies(req, res);
    const currentTheme = cookies.get(currentThemeKey) === 'dark' ? 'dark' : 'light';
    const html = pug.renderFile(path.join(viewsPath, 'edit-post.pug'), {
      pageTitle: '投稿の編集 - NNチャット',
      currentTheme,
      post,
      errorMessage,
      oneTimeToken: await issueToken(req.user)
    });
    res.writeHead(statusCode, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(html);
  }

  async function handleEdit(req, res, queryParams) {
    if (req.method !== 'GET' && req.method !== 'POST') {
      util.handleBadRequest(req, res);
      return;
    }
    const params = req.method === 'POST' ? await readForm(req) : queryParams;
    const id = parsePostId(params.get('id'));
    if (id === null) {
      util.handleBadRequest(req, res, '投稿IDが不正です');
      return;
    }
    if (req.method === 'POST' && !(await consumeToken(req.user, params.get('oneTimeToken')))) {
      util.handleBadRequest(req, res, 'フォームが無効です。ページを再読み込みしてください');
      return;
    }
    const post = await prisma.post.findUnique({ where: { id } });
    if (!post) {
      util.handleNotFound(req, res);
      return;
    }
    if (req.user !== post.postedBy) {
      util.handleForbidden(req, res, 'この投稿を編集する権限がありません');
      return;
    }
    if (req.method === 'GET') {
      await renderEditForm(req, res, post);
      return;
    }
    const content = params.get('content');
    if (!content || !content.trim()) {
      await renderEditForm(req, res, { ...post, content: content || '' }, '本文を入力してください', 400);
      return;
    }
    // 更新時にも投稿者を条件に含め、本文以外の項目は変更しない。
    const result = await prisma.post.updateMany({
      where: { id, postedBy: req.user },
      data: { content }
    });
    if (result.count === 0) {
      util.handleNotFound(req, res);
      return;
    }
    handleRedirectPosts(req, res);
  }

  async function handleDelete(req, res) {
    if (req.method !== 'POST') {
      util.handleBadRequest(req, res);
      return;
    }
    const params = await readForm(req);
    const id = parsePostId(params.get('id'));
    if (id === null) {
      util.handleBadRequest(req, res, '投稿IDが不正です');
      return;
    }
    if (!(await consumeToken(req.user, params.get('oneTimeToken')))) {
      util.handleBadRequest(req, res, 'フォームが無効です。ページを再読み込みしてください');
      return;
    }
    const post = await prisma.post.findUnique({ where: { id } });
    if (!post) {
      util.handleNotFound(req, res);
      return;
    }
    if (req.user !== post.postedBy && req.user !== 'admin') {
      util.handleForbidden(req, res);
      return;
    }
    await prisma.post.delete({ where: { id } });
    handleRedirectPosts(req, res);
  }

  return {
    handle: safelyHandle(handle),
    handleDelete: safelyHandle(handleDelete),
    handleEdit: safelyHandle(handleEdit)
  };
}

module.exports = {
  ...createPostsHandler(new PrismaClient()),
  createPostsHandler
};
