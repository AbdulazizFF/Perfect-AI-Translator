// A site can flip a container, then flip its original children back. A new
// sibling misses that second transform. Measure the actual insertion parent.
function localAxes(style: CSSStyleDeclaration) {
  if (style.display === 'inline' || style.display === 'contents') return null
  const { rotate, scale, transform } = style
  if (rotate === 'none' && scale === 'none' && transform === 'none') return null
  const matrix = new DOMMatrix()
  // Individual CSS transforms precede the transform list. Translation and
  // transform-origin only change position, so leave them to the browser.
  if (rotate !== 'none') {
    const parts = rotate.split(' ')
    const degrees = parseFloat(parts.pop()!)
    const axis = parts.join(' ')
    if (axis === 'x') matrix.rotateAxisAngleSelf(1, 0, 0, degrees)
    else if (axis === 'y') matrix.rotateAxisAngleSelf(0, 1, 0, degrees)
    else if (parts.length === 3)
      matrix.rotateAxisAngleSelf(Number(parts[0]), Number(parts[1]), Number(parts[2]), degrees)
    else matrix.rotateSelf(degrees)
  }
  if (scale !== 'none') {
    const [x, y, z] = scale.split(' ').map(Number)
    matrix.scaleSelf(x, y ?? x, z ?? 1)
  }
  if (transform !== 'none') matrix.multiplySelf(new DOMMatrix(transform))
  return matrix
}

export interface TranslationLayout {
  fontSize: string
  inside: boolean
  transform: string
  before: boolean
}

export function translationLayout() {
  // Shared only for the read phase of one batch. A site can change its
  // layout between batches, including during navigation and cache restore.
  const cache = new Map<Element, DOMMatrix | null>()
  function axes(parent: Element | null): DOMMatrix | null {
    if (!parent) return null
    if (cache.has(parent)) return cache.get(parent)!
    const outer = axes(parent.parentElement)
    const local = localAxes(getComputedStyle(parent))
    const result = outer && local ? outer.multiply(local) : outer ?? local
    cache.set(parent, result)
    return result
  }
  return (element: HTMLElement): TranslationLayout => {
    const parent = element.parentElement
    const inside = element.matches('td,th,li,dt,dd,body') ||
      (!!parent && /flex|grid/.test(getComputedStyle(parent).display))
    const matrix = axes(inside ? element : parent)
    let transform = 'none'
    let before = false
    if (matrix) {
      const { a, b, c, d } = matrix
      const length = Math.hypot(a, b)
      const determinant = a * d - b * c
      // Undo orientation only. Preserve site zoom and avoid inverting
      // collapsed axes or reacting to floating-point noise from full turns.
      if (Math.abs(determinant) > 1e-8 && (a < 0 || determinant < 0 || Math.abs(b) > 1e-6)) {
        const sign = Math.sign(determinant)
        const x = a / length
        const y = b / length
        transform = `matrix(${x},${-sign * y},${y},${sign * x},0,0)`
        before = d < -1e-6
      }
    }
    return { fontSize: getComputedStyle(element).fontSize, inside, transform, before }
  }
}
