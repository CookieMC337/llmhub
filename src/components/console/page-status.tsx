"use client";

import type { ReactNode } from "react";
import { Alert, Button, Spinner } from "@heroui/react";
import { RotateCcw, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { LoadStatus } from "@/types/actions";
import PageHeader, { type PageBackLink } from "./page-header";
import { PAGE_SKELETONS } from "./page-skeletons";
import { SECTION_SKELETONS } from "./section-skeletons";
import { FiltersSkeleton, HeaderSkeleton, StatsSkeleton, TabsSkeleton, type StatCount } from "./skeletons";

type PageShape = {
  layout?: keyof typeof PAGE_SKELETONS;
  stats?: StatCount;
  tabs?: boolean;
  filters?: number;
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: LucideIcon;
  back?: PageBackLink;
};

function LoadingRegion({ heading, className, children }: { heading?: ReactNode; className?: string; children: ReactNode }) {
  const t = useTranslations("Common");
  return (
    <div>
      {heading}
      <output aria-live="polite" className="sr-only">
        {t("loading")}
      </output>
      <div aria-busy="true" className={className}>
        {children}
      </div>
    </div>
  );
}

export function PageLoading({
  title,
  subtitle,
  icon,
  back,
  actions,
  children,
  header = false,
  layout = "table",
  stats,
  tabs,
  filters,
}: PageShape & { header?: boolean; actions?: ReactNode; children?: ReactNode }) {
  const Layout = PAGE_SKELETONS[layout];
  let heading: ReactNode;
  if (title) {
    heading = <PageHeader icon={icon} back={back} title={title} subtitle={subtitle} subtitlePending={!subtitle} actions={actions} />;
  } else if (header) {
    heading = <HeaderSkeleton />;
  }

  return (
    <LoadingRegion heading={heading} className="space-y-5">
      {filters ? <FiltersSkeleton fields={filters} /> : null}
      {tabs ? <TabsSkeleton /> : null}
      {stats ? <StatsSkeleton count={stats} /> : null}
      {children ?? <Layout />}
    </LoadingRegion>
  );
}

export function SectionLoading({ shape = "list", rows = 3 }: { shape?: keyof typeof SECTION_SKELETONS; rows?: number }) {
  const Section = SECTION_SKELETONS[shape];
  return (
    <LoadingRegion>
      <Section rows={rows} />
    </LoadingRegion>
  );
}

export function LoadError({ state, title, className }: { state: LoadStatus; title?: string; className?: string }) {
  const t = useTranslations("Common");
  const tError = useTranslations("Error");
  if (state.error === null) return null;
  return (
    <Alert status="danger" className={className}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{title ?? t("loadFailed")}</Alert.Title>
        <Alert.Description>{tError("code", { code: state.error })}</Alert.Description>
      </Alert.Content>
      <Button size="sm" variant="danger-soft" isPending={state.pending} onPress={() => state.reload()}>
        {({ isPending }) => (
          <>
            {isPending ? <Spinner color="current" size="sm" /> : <RotateCcw size={14} aria-hidden />}
            {t("retry")}
          </>
        )}
      </Button>
    </Alert>
  );
}

export default function PageStatus({ state, ...shape }: PageShape & { state: LoadStatus }) {
  if (state.error === null) return <PageLoading {...shape} />;
  const { title, subtitle, icon, back } = shape;
  if (!title) return <LoadError state={state} />;
  return (
    <div>
      <PageHeader icon={icon} back={back} title={title} subtitle={subtitle} />
      <LoadError state={state} />
    </div>
  );
}
