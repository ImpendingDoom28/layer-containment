import { useMemo } from "react";

import { createIdCounter } from "../../shared/idCounter";

export const useNextId = () => useMemo(createIdCounter, []);
