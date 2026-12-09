export const mdaMobileViewport = {
  name: "mda mobile",
  styles: {
    width: "360px",
    height: "800px",
  },
  type: "mobile",
} as const;

export const mobileStoryGlobals = {
  viewport: {
    value: "mdaMobile",
  },
} as const;

export const mobileStoryParameters = {
  viewport: {
    options: {
      mdaMobile: mdaMobileViewport,
    },
  },
} as const;
