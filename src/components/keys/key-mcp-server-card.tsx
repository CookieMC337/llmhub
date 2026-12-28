import { Alert, Card, Chip, Disclosure, Separator, Switch } from "@heroui/react";
import { ArrowUpRight } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import AccessLevelField from "@/components/mcp/access-level-field";
import { useAccessLabels } from "@/components/mcp/access-labels";
import ToolAccessList from "@/components/mcp/tool-access-list";
import { Link } from "@/i18n/routing";
import type { McpKeyAccessChoice } from "@/types/mcp";
import type { KeyMcpRow } from "./key-mcp-access";

function statusColor(status: KeyMcpRow["status"]): "success" | "warning" | "danger" | "default" {
  if (status === "available") return "success";
  if (status === "unconnected") return "warning";
  if (status === "blocked") return "danger";
  return "default";
}

export default function KeyMcpServerCard({
  row,
  kind,
  limited,
  saving,
  onInclude,
  onChange,
}: {
  row: KeyMcpRow;
  kind: "token" | "key";
  limited: boolean;
  saving: boolean;
  onInclude: (included: boolean) => void;
  onChange: (choice: McpKeyAccessChoice) => void;
}) {
  const t = useTranslations("Keys.mcp");
  const tMcp = useTranslations("Mcp");
  const tAccess = useTranslations("Mcp.access");
  const format = useFormatter();
  const labels = useAccessLabels();
  const { server, choice, included, changed, status, toolCount, ceiling } = row;
  const parts = [
    ...(server.defaultAccess !== "none" ? [`${tAccess("defaultSource")}: ${tAccess("level", { access: server.defaultAccess })}`] : []),
    ...server.inherited.map((rule) => `${labels.source({ kind: "rule", rule })}: ${labels.summary(rule)}`),
  ];
  const aboveLine = parts.length ? tAccess("above", { list: format.list(parts, { type: "conjunction" }) }) : t("aboveNone", { kind });

  return (
    <Card variant="secondary">
      <Card.Content className="flex-row items-start gap-3">
        {limited ? (
          <Switch
            aria-label={t("list.include", { server: server.name })}
            isSelected={included}
            onChange={onInclude}
            isDisabled={saving}
            className="pt-0.5"
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Content>
          </Switch>
        ) : null}
        <Disclosure className="min-w-0 flex-1">
          <Disclosure.Heading>
            <Disclosure.Trigger className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-medium break-all text-foreground">{server.name}</span>
                {server.kind === "hosted" ? (
                  <Chip size="sm" variant="soft">
                    {tMcp("hosted")}
                  </Chip>
                ) : null}
                {server.kind === "media" ? (
                  <Chip size="sm" variant="soft">
                    {tMcp("media.badge")}
                  </Chip>
                ) : null}
                {changed ? (
                  <Chip size="sm" variant="soft" color="accent">
                    {t("changed")}
                  </Chip>
                ) : null}
              </span>
              <span className="flex items-center gap-2">
                <Chip size="sm" variant="soft" color={statusColor(status)}>
                  {status === "available" ? t("toolCount", { count: toolCount, total: server.tools.length }) : t("status", { status, kind })}
                </Chip>
                <Disclosure.Indicator />
              </span>
            </Disclosure.Trigger>
          </Disclosure.Heading>
          <Disclosure.Content>
            <Disclosure.Body className="flex flex-col gap-4 pt-4">
              {server.description ? <p className="text-sm text-muted">{server.description}</p> : null}
              <p className="text-sm text-muted">{aboveLine}</p>
              <Link
                href={`/mcp/${server.serverId}?tab=access`}
                className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-accent"
              >
                {t("allRules", { server: server.name })}
                <ArrowUpRight size={14} aria-hidden />
              </Link>
              {status === "unconnected" ? (
                <Alert status="warning">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{t("unconnected")}</Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : null}
              <AccessLevelField
                value={choice.access}
                onChange={(next) =>
                  onChange({ ...choice, access: next, extraTools: [], blockedTools: next === "none" ? [] : choice.blockedTools })
                }
                context="rule"
                ceiling={choice.access === "inherit" ? null : ceiling.level}
                ceilingSource={ceiling.limitedBy ? labels.source(ceiling.limitedBy) : undefined}
                isDisabled={saving}
              />
              <Separator />
              <ToolAccessList
                tools={server.tools}
                grant={choice}
                ceiling={ceiling}
                onChange={(next) => onChange({ ...choice, ...next })}
                isDisabled={saving}
              />
            </Disclosure.Body>
          </Disclosure.Content>
        </Disclosure>
      </Card.Content>
    </Card>
  );
}
