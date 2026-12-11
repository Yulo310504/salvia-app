import type { Config } from 'tailwindcss';

// Todas as cores vêm dos tokens Sálvia (CSS variables em globals.css).
// O tema de cada nutricionista sobrescreve só --primary*, --accent* e --font-sans.
const v = (name: string) => `var(--${name})`;

export default {
  content: ['./src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: v('surface'),
        'surface-muted': v('surface-muted'),
        border: v('border'),
        'border-strong': v('border-strong'),
        ink: v('ink'),
        'ink-muted': v('ink-muted'),
        primary: v('primary'),
        'on-primary': v('on-primary'),
        'primary-soft': v('primary-soft'),
        'primary-ink': v('primary-ink'),
        accent: v('accent'),
        'accent-soft': v('accent-soft'),
        'accent-ink': v('accent-ink'),
        success: v('success'),
        warning: v('warning'),
        danger: v('danger'),
        info: v('info'),
      },
      fontFamily: { sans: ['var(--font-sans)', 'Inter', 'system-ui', 'sans-serif'] },
      borderRadius: { sm: '6px', md: '12px', lg: '16px' },
      boxShadow: {
        card: '0 1px 2px rgba(27,36,32,0.04), 0 4px 14px rgba(27,36,32,0.035)',
        lift: '0 2px 4px rgba(27,36,32,0.04), 0 12px 28px rgba(27,36,32,0.07)',
      },
      keyframes: {
        rise: { from: { opacity: '0', transform: 'translateY(10px)' }, to: { opacity: '1', transform: 'none' } },
        grow: { from: { transform: 'scaleX(0)' }, to: { transform: 'scaleX(1)' } },
      },
      animation: {
        rise: 'rise .5s cubic-bezier(.2,.8,.2,1) both',
        grow: 'grow .9s cubic-bezier(.2,.8,.2,1) both',
      },
    },
  },
  plugins: [],
} satisfies Config;
