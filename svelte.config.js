// Accessibility warnings fail the build instead of scrolling past.
export default {
  onwarn(warning, handler) {
    if (warning.code?.startsWith("a11y")) {
      throw new Error(`a11y: ${warning.message} (${warning.filename})`);
    }
    handler(warning);
  },
};
