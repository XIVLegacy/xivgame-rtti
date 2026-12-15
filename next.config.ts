import type { NextConfig } from 'next'

const config: NextConfig = {
  output: 'export',
  // Set for hosting under a sub-path, such as a project page
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || '',
}

export default config
