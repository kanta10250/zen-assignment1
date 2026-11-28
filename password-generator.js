'use strict';
const { randomInt } = require('node:crypto');

const passwordLength = 12;
const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function generatePassword() {
  // 各文字を均等に選び、条件を満たさない候補は全体を作り直す。
  while (true) {
    let password = '';
    for (let i = 0; i < passwordLength; i++) {
      password += charset[randomInt(charset.length)];
    }
    if (/[a-z]/.test(password) && /[A-Z]/.test(password) && /[0-9]/.test(password)) {
      return password;
    }
  }
}

if (require.main === module) {
  console.log(generatePassword());
}

module.exports = { generatePassword };
