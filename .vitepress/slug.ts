// The code hosts' anchor rule, which the source repositories check their links against.
export const slugify = (heading: string) =>
  heading.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-')
