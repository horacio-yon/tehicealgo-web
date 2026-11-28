import { registerHooks } from 'node:module'
import { resolveAlias } from './node-alias-resolve.js'

registerHooks({ resolve: resolveAlias })
