const modules = import.meta.glob(['./*.js', '!./index.js', '!./*.test.js'], { eager: true })

export const states = Object.entries(modules)
  .flatMap(([, m]) => m.default)
