export const bundled = {
  Tajawal: 'تجوال',
  Cairo: 'كايرو',
  Almarai: 'المراعي',
  'Noto Naskh Arabic': 'نسخ نوتو',
}
type FaceData = { weight: string; subset: string; data: string }

// Read only packaged resources, without making extension files web-accessible.
export async function fontFiles(name: string): Promise<FaceData[]> {
  if (!Object.hasOwn(bundled, name)) return []
  const id = name.toLowerCase().replaceAll(' ', '-')
  return Promise.all(
    ['arabic', 'latin'].flatMap((subset) =>
      ['400', '700'].map(async (weight) => {
        const path = 'fonts/' + id + '-' + subset + '-' + weight + '-normal.woff2'
        const response = await fetch(chrome.runtime.getURL(path))
        if (!response.ok) throw Error()
        const data = btoa(String.fromCharCode(...new Uint8Array(await response.arrayBuffer())))
        return { weight, subset, data }
      }),
    ),
  )
}
const loading = new Set<string>()
export function fontName(name: string) {
  if (!Object.hasOwn(bundled, name)) return name
  // A private family name avoids changing a site's own Cairo or Tajawal text.
  const alias = 'Reader ' + name
  if (!loading.has(name)) {
    loading.add(name)
    void chrome.runtime
      .sendMessage({ kind: 'fontFiles', name })
      .then(async (files: FaceData[]) => {
        if (files.length !== 4) throw Error()
        const faces = await Promise.all(
          files.map(({ data, weight, subset }) => {
            const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
            return new FontFace(alias, bytes, {
              weight,
              display: 'swap',
              unicodeRange:
                subset === 'arabic'
                  ? 'U+0600-06FF,U+0750-077F,U+0870-089F,U+08A0-08FF,U+200C-200F,U+FB50-FDFF,U+FE70-FEFF'
                  : 'U+0000-024F,U+1E00-1EFF,U+2000-200B,U+2010-206F,U+20AC,U+2122',
            }).load()
          }),
        )
        for (const face of faces) document.fonts.add(face)
      })
      .catch(() => loading.delete(name))
  }
  return alias
}
