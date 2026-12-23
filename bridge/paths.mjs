import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Yerel beyin, kulak ve bilgi bankası. D: sürücüsü yoksa kullanıcı klasöründe. */
export const LOCAL_DIR =
  process.env.CADOR_LOCAL_DIR ?? (existsSync('D:\\') ? 'D:\\Cador-Yerel' : join(homedir(), '.cador', 'yerel'))
