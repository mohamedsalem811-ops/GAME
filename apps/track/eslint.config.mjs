import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: ['.next/**', 'next-env.d.ts', 'out/**'] },
  {
    // React Compiler rules: they flag our plain data-loading effects and map refs, which are fine without the compiler.
    rules: {
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/purity': 'off',
      // Photos are private, behind short-lived signed links: next/image can't cache or resize them.
      '@next/next/no-img-element': 'off',
    },
  },
];

export default config;
