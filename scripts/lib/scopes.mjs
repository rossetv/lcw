export function scopeChange({ area, folders, with: agreed }) {
  return { note: `scope: ${area}`, apply(state) { state.scope = { area, folders: [], since: new Date().toISOString(), with: [] } } }
}

export function scopeEnd() {
  return { note: 'scope done', apply(state) { state.scope = null } }
}

export function scopesIn(repoKey, exceptRunId) {
  return []
}

export function scopeLines(repoKey, exceptRunId) {
  return ''
}
