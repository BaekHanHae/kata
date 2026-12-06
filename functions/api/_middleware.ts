import { measureRequest, type AuthTiming } from '../../server/request-timing'

export function onRequest({ request, next, authTiming }: {
  request: Request; next: () => Promise<Response>; authTiming?: AuthTiming
}) {
  return measureRequest(request, () => next(), authTiming)
}
