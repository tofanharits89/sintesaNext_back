export const DOMPurify = {
  sanitize: (input) => input,
  addHook: () => {},
  removeHook: () => {},
  removeHooks: () => {},
  removeAllHooks: () => {},
};

export const sanitize = DOMPurify.sanitize;

export default DOMPurify;
