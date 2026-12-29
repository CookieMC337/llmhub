import { useFormatter, useTranslations } from "next-intl";

const SHOWN_NAMES = 10;

export function useShownNames(): (names: readonly string[]) => string[] {
  const t = useTranslations("ModelBulk");
  return (names) => {
    const rest = names.length - SHOWN_NAMES;
    return rest > 0 ? [...names.slice(0, SHOWN_NAMES), t("rest", { count: rest })] : [...names];
  };
}

export function useShortNames(): (names: readonly string[]) => string {
  const format = useFormatter();
  const shown = useShownNames();
  return (names) => format.list(shown(names), { type: "conjunction" });
}
