const { GetObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const r2 = require("../config/r2");
const { cloudflare } = require("../config/env");

async function presign(key, expiresIn) {
  const bucket = cloudflare.bucket;
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  const url = await getSignedUrl(r2, command, { expiresIn });
  return { bucket, key, url, expires_in: expiresIn, expires_at: new Date(Date.now() + expiresIn * 1000).toISOString() };
}

module.exports = { presign };
