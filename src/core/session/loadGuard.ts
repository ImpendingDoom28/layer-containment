// A new attempt invalidates every outstanding continuation, including errors.
export const createLoadGuard = () => {
  let generation = 0;
  return {
    begin: () => {
      const own = ++generation;
      return () => own === generation;
    },
    cancel: () => {
      generation++;
    },
  };
};
