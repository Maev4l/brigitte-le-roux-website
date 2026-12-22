const PING_MS = 10_000

const encoder = new TextEncoder()
const frame = (type, data) => encoder.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)

// Server-sent events. The work starts at once and does not depend on the reader:
// Lambda freezes the function when the response ends, and a closed page must not stop the work.
export const streamResponse = ({ work, toError, pingMs = PING_MS }) => {
  let controller = null
  let open = true
  const queue = []

  const send = (type, data) => {
    if (!open) return
    const bytes = frame(type, data)
    if (controller) controller.enqueue(bytes)
    else queue.push(bytes)
  }

  const finish = () => {
    clearInterval(timer)
    if (!open) return
    open = false
    controller?.close()
  }

  const timer = setInterval(() => send('ping', {}), pingMs)
  work(send)
    .catch((error) => ({ type: 'error', data: toError(error) }))
    .then(({ type, data }) => {
      send(type, data)
      finish()
    })

  const body = new ReadableStream({
    start(c) {
      controller = c
      for (const bytes of queue.splice(0)) c.enqueue(bytes)
      if (!open) c.close()
    },
    cancel() {
      open = false
      clearInterval(timer)
    },
  })
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
  })
}
