import { searchChapters } from '../search.js'

export function searchRoutes(app, { db }) {
  app.get('/api/search', (req) => {
    const { q = '', book = '' } = req.query
    return { results: searchChapters(db, q, book || null) }
  })
}
