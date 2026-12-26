import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';



export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', '');
  const isDevServer = command === 'serve';
  return {
    // base: '/audioplayer/',
    server: {
      // port: 5173,
      strictPort: false,
      // host: '0.0.0.0',
      // Required headers for FFmpeg WASM (SharedArrayBuffer support)
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    },
    preview: {
      // port: 4173,
      strictPort: false,
      // host: '0.0.0.0',
      // Required headers for FFmpeg WASM (SharedArrayBuffer support)
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    },
    plugins: [
      react(),
      VitePWA({
        // injectRegister: null, // Disable auto-registration to prevent conflict with coi-serviceworker
        registerType: 'autoUpdate',
        workbox: {
          // Include WASM, Worker, and core local WOFF2 fonts in PWA precaching
          // (CJK 350+ font slices are excluded from initial precache to keep install fast and cached via CacheFirst below)
          globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,worker.js,woff2}'],
          globIgnores: ['**/fonts/noto-sans-sc/**', '**/fonts/noto-sans-jp/**', '**/fonts/noto-sans-kr/**'],
          // Increase limit to handle the 30MB+ FFmpeg WASM file
          maximumFileSizeToCacheInBytes: 50 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /\/fonts\/.*\.(?:woff2|css)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'local-bundled-fonts-v1',
                expiration: {
                  maxEntries: 750,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts-stylesheets-2',
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-webfonts-2',
                expiration: {
                  maxEntries: 100,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        manifest: {
          name: 'Immersive Audio Player',
          short_name: 'AudioPlayer',
          description: 'An immersive audio player application',
          theme_color: '#09090b',
          background_color: '#09090b',
          display: 'standalone',
          icons: [
            {
              src: 'icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any maskable'
            }
          ]
        }
      })
    ],
    assetsInclude: ['**/*.wasm', '**/*.worker.js'],
    define: {
      // Only expose GEMINI_API_KEY in local dev server; never bake secret keys into production builds.
      'process.env.API_KEY': JSON.stringify(isDevServer ? (env.GEMINI_API_KEY || '') : ''),
      'process.env.GEMINI_API_KEY': JSON.stringify(isDevServer ? (env.GEMINI_API_KEY || '') : '')
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    },
    optimizeDeps: {
      exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util']
    }
  };
});
