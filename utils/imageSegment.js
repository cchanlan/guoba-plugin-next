/** Only construct outgoing images here; leave protocol/UI input models unchanged. */
export function imageSegment(file, options = {}) {
  const segment = globalThis.segment
  const image = typeof segment?.image === 'function'
    ? segment.image(file)
    : {type: 'image', file}
  return Object.keys(options).length ? {...image, ...options} : image
}
