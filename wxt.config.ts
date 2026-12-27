import { defineConfig } from 'wxt'

export default defineConfig({
  manifest: {
    name: '__MSG_extensionName__',
    default_locale: 'en',
    description: '__MSG_description__',
    permissions: ['activeTab', 'storage', 'scripting', 'alarms'],
    optional_host_permissions: [
      'https://*/*',
      'http://localhost/*',
      'http://127.0.0.1/*',
      'http://[::1]/*',
    ],
  },
})
