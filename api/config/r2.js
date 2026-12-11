const { S3Client } = require("@aws-sdk/client-s3");
const { cloudflare } = require("./env");

const r2 = new S3Client({
  region: "auto",
  endpoint: `https://${cloudflare.accountId}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: cloudflare.accessKeyId,
    secretAccessKey: cloudflare.secretAccessKey,
  },
});

module.exports = r2;
