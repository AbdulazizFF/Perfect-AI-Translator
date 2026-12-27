// Adapted from Perfect RTL classify.js (MIT, see public/licenses/perfect-rtl.txt).
const smartRtlTokenPattern =
  /(?<phone>(?<![\p{L}\p{N}])(?:tel:\+?|\+)(?:\d[ ().-]?){6,14}\d(?!\d))|(?<url>(?:https?:\/\/|www\.)[^\s<>"“”،؛؟]+)|(?<email>(?<![\p{L}\p{M}\p{N}_%+.-])(?:mailto:)?[\p{L}\p{M}\p{N}_%+.-]+@(?:[\p{L}\p{M}\p{N}-]+\.)+[\p{L}\p{M}\p{N}-]+)|(?<percent>(?<![\p{Nd}.,٫٬])\p{Nd}+(?:[.,٫٬]\p{Nd}+)*[ \u00a0\u202f]?[%٪])/giu

export function classify(text: string) {
  const arabic = /\p{Script_Extensions=Arabic}/u
  const ltr = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Devanagari}]/u
  const right = /[\p{Script=Hebrew}\p{Script=Adlam}]/u
  const east = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
  let extraRight = 0
  let extraLeft = 0
  let first
  let ar = 0
  let left = 0
  const prose = text.replace(smartRtlTokenPattern, ' ').replace(/\p{Extended_Pictographic}/gu, ' ')

  for (const letter of prose.normalize('NFC').match(/\p{L}/gu) ?? []) {
    if (letter === 'ـ') continue
    if (arabic.test(letter)) {
      first ??= 'rtl'
      ar++
    } else if (ltr.test(letter)) {
      first ??= 'ltr'
      left++
    } else if (right.test(letter)) {
      first ??= 'other-rtl'
      extraRight++
    } else if (east.test(letter)) {
      first ??= 'ltr'
      extraLeft++
    } else {
      return null
    }
  }
  // Expand the vote only for Arabic mixtures. Leave standalone scripts to the site.
  if (!first || (!ar && (extraRight || extraLeft))) return null
  return first === 'rtl' || ar + extraRight > left + extraLeft ? 'rtl' : 'ltr'
}
export function direction(text: string, target: string, smart: boolean) {
  if (smart) {
    const result = classify(text.replace(/`[^`]*`/g, ' '))
    if (result) return result
  }
  return /^(ar|fa|he|ur|ps|dv|yi|ug|sd|ckb)\b/i.test(target) ? 'rtl' : 'auto'
}
