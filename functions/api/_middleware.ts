import { measureRequest } from '../../server/request-timing'

export function onRequest({ request, next }: { request: Request; next: () => Promise<Response> }) {
  return measureRequest(request, () => next())
}
