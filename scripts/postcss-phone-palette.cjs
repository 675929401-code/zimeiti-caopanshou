// A phone renders the soft-white palette even when the account uses a dark
// theme. Keep the original selector specificity and account preference.
module.exports = () => ({
  postcssPlugin: "phone-soft-white",
  OnceExit(root) {
    root.walkRules(rule => {
      if (!rule.selector.includes("[data-")) return;
      rule.selector = rule.selector.replace(
        /\[data-(theme|mode)=(['"]?)(soft-white|lattice|crystal-aurora|stellar-blue|light|dark)\2\]/g,
        (original, attribute, _quote, value) => {
          const light = attribute === "theme" ? value === "soft-white" : value === "light";
          return light
            ? `:is(${original},[data-phone-soft-white])`
            : `${original}:where(:not([data-phone-soft-white]))`;
        },
      );
    });
  },
});
module.exports.postcss = true;
