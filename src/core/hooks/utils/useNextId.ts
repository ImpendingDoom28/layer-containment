import { useMemo } from "react";

import { createIdCounter } from "../../../utils/idCounter";

export const useNextId = () => useMemo(createIdCounter, []);
