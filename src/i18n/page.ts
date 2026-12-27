import { locale, t } from './locale'
function localize(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) node.data = t(node.data)
    if (node instanceof HTMLTemplateElement) localize(node.content)
    if (node instanceof Element)
      for (const attr of ['placeholder', 'aria-label', 'title']) {
        const value = node.getAttribute(attr)
        if (value) node.setAttribute(attr, t(value))
      }
  }
}
document.documentElement.lang = locale()
if (document.title === '__MSG_extensionName__') document.title = chrome.runtime.getManifest().name
document.documentElement.dir = locale() === 'ar' ? 'rtl' : 'ltr'
if (locale() !== 'ar') localize(document)
const choice = document.querySelector<HTMLSelectElement>('#uiLanguage')!
choice.value = localStorage.getItem('uiLanguage') ?? 'auto'
choice.onchange = async () => {
  await chrome.storage.local.set({ uiLanguage: choice.value })
  localStorage.setItem('uiLanguage', choice.value)
  location.reload()
}
