-- CreateTable
CREATE TABLE "Post" (
    "id" SERIAL NOT NULL,
    "content" TEXT NOT NULL,
    "postedBy" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OneTimeToken" (
    "user" VARCHAR(255) NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "OneTimeToken_pkey" PRIMARY KEY ("user")
);

-- アプリは所有者のDB接続でアクセスする。Supabaseの公開APIからはポリシーなしで拒否する。
ALTER TABLE "Post" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OneTimeToken" ENABLE ROW LEVEL SECURITY;
