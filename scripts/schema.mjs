import Ajv from 'ajv/dist/2020.js'
import standalone from 'ajv/dist/standalone/index.js'
import { writeFileSync } from 'node:fs'
import schema from '../src/contracts/config.schema.json' with { type: 'json' }

const ajv = new Ajv({ code: { source: true }, ownProperties: true })
writeFileSync('src/contracts/generated.cjs', standalone(ajv, ajv.compile(schema)))
