export function loadConfig(env = process.env) {
  const password = env.NOVEL_PASSWORD
  if (!password) throw new Error('NOVEL_PASSWORD 环境变量未设置')
  const port = Number(env.PORT || 8080)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT 无效: ${env.PORT}`)
  }
  return {
    port,
    host: env.HOST || '0.0.0.0',
    password,
    libraryDir: env.LIBRARY_DIR || '/opt/novel-reading/library',
    dataDir: env.DATA_DIR || '/opt/novel-reading/data',
  }
}
