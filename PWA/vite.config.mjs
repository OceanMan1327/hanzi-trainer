import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';

export default defineConfig({
  root:fileURLToPath(new URL('./src',import.meta.url)),
  base:'./',
  publicDir:false,
  build:{
    outDir:fileURLToPath(new URL('./dist',import.meta.url)),
    emptyOutDir:true,
    rolldownOptions:{
      output:{
        assetFileNames:asset=>asset.names.includes('manifest.webmanifest')?'manifest.webmanifest':'assets/[name]-[hash][extname]',
      },
    },
  },
});
