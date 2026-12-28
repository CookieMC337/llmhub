"use client";

import { Card } from "@heroui/react";
import { ArrowRight, Building2, KeyRound, Network, Shield, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import { Link } from "@/i18n/routing";
import type { OverviewConcept } from "@/types/console";

const ICONS: Record<OverviewConcept, LucideIcon> = {
  company: Building2,
  key: KeyRound,
  preset: Network,
  guardrail: Shield,
};

function conceptColumns(count: number) {
  if (count === 4) return "sm:grid-cols-2 xl:grid-cols-4";
  if (count === 3) return "lg:grid-cols-3";
  return "sm:grid-flow-col sm:auto-cols-fr";
}

export default function ConceptCards({ concepts }: { concepts: readonly { id: OverviewConcept; href: string | null }[] }) {
  const t = useTranslations("Overview.concepts");
  const headingId = useId();
  const links = concepts.flatMap(({ id, href }) => (href ? [{ id, href }] : []));
  if (!links.length) return null;
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-base font-semibold tracking-tight text-foreground">
        {t("title")}
      </h2>
      <ul className={`grid gap-3 ${conceptColumns(links.length)}`}>
        {links.map(({ id, href }) => (
          <li key={id} className="flex min-w-0">
            <Card<"a"> render={(props) => <Link {...props} href={href} />} className="group w-full gap-2">
              <Card.Header className="flex-row items-center gap-2">
                <IconTile icon={ICONS[id]} size="sm" />
                <Card.Title className="group-hover:text-accent motion-safe:transition-colors">{t(`${id}.title`)}</Card.Title>
                <ArrowRight size={16} aria-hidden className="ml-auto shrink-0 text-muted group-hover:text-accent" />
              </Card.Header>
              <Card.Description>{t(`${id}.body`)}</Card.Description>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
