import type { FontMap } from '../themes/fonts'
import type { Appearance } from '../themes/engine'
import type { MemoryAction } from '../platform/memory'
import type { Term, Match } from '../core/terms'
import type { Reading } from '../core/reader'
import type { Connection, Preferences } from '../core/config'

export interface HistoryRow {
  key: string
  text: string
  contexts: string[]
  profile: string
  language: string
  target: string
  preferred: boolean
  stale: boolean
  terms: Match[]
}

export type SiteChange = { blocked: boolean } | { profile: Preferences['profile'] | null }
export type Command =
  | { kind: 'fontFiles'; name: string }
  | { kind: 'saveAppearance'; appearance: Appearance }
  | { kind: 'themeSettings'; fonts?: boolean }
  | { kind: 'memory'; action?: MemoryAction }
  | { kind: 'transfer'; revision: number; text?: string }
  | { kind: 'site'; host: string; revision: number; change: SiteChange }
  | { kind: 'terms'; host: string; revision: number; terms: Term[] }
  | { kind: 'vault' | 'lock' }
  | { kind: 'unlock'; password: string; remember?: boolean; local?: boolean }
  | { kind: 'open' | 'settings' | 'restore' | 'stop' }
  | {
      kind: 'connect'
      credential?: {
        secrets: Record<string, string>
        password?: string
        confirmation?: string
        local?: boolean
      }
      connection: Connection
      revision: number
      profile: Preferences['profile']
    }
  | { kind: 'tune'; revision: number; preferences: Partial<Preferences> }
  | { kind: 'history' }
  | {
      kind: 'preview'
      force?: boolean
      retry?: string
      affected?: string[]
      reading: Reading
      revision: number
      preferences: Preferences
    }
  | { kind: 'confirm'; id: string; summarize?: boolean }
  | { kind: 'view'; only: boolean }
  | { kind: 'direction'; smart: boolean }
  | { kind: 'reader' }
  | { kind: 'wake'; id: string }

export type ReaderCommand =
  | { kind: 'fonts'; fonts: FontMap }
  | { kind: 'reader'; appearance: Appearance; smart: boolean; fonts: FontMap; locale: 'ar' | 'en' }
  | { kind: 'invalidate'; keys: string[] }
  | { kind: 'history'; includePartial?: boolean }
  | {
      kind: 'scan'
      smart?: boolean
      fonts?: FontMap
      locale?: 'ar' | 'en'
      retry?: string
      resume?: boolean
      batchSize: number
      sourceLimit: number
      id: string
      reading: Reading
    }
  | { kind: 'skip' | 'flush' | 'check' | 'next' | 'stop'; id: string }
  | {
      kind: 'show'
      id: string
      translations: string[]
      terms: Match[]
      contexts: string[]
      profile: Preferences['profile']
      target: string
    }
  | { kind: 'view'; only: boolean }
  | { kind: 'direction'; smart: boolean }
  | { kind: 'restore' | 'state' }
