// The product name in prose is PYN; `pyn` stays lowercase where it is code, a path or a package (`pyn.toml`, `pyn-web`).
export const BRAND = /(?<![\w./@~-])pyn(?![\w-]|\.\w|\/)/gi

export const brandText = (text: string) => text.replace(BRAND, 'PYN')
