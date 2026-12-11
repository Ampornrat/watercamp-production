import { createFileRoute } from '@tanstack/react-router'
import { getPresignedGetUrl } from '@/lib/r2.server'

export const Route = createFileRoute('/uploads/contest/$')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const subpath = (params as any)._splat as string ?? ''
        if (subpath.includes('../') || subpath.startsWith('..')) return new Response('Not found', { status: 404 })

        try {
          const key = `contest/${subpath}`
          const signedUrl = await getPresignedGetUrl(key, 86400)
          return new Response(null, {
            status: 302,
            headers: { Location: signedUrl },
          })
        } catch {
          return new Response('Not found', { status: 404 })
        }
      },
    },
  },
})
