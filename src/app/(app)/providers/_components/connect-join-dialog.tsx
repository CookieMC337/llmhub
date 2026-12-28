"use client";

import { useState, useTransition } from "react";
import {
  Alert,
  Button,
  Card,
  Description,
  FieldError,
  Input,
  InputGroup,
  Label,
  Switch,
  TextField,
  toast,
  type useOverlayState,
} from "@heroui/react";
import { Cable, Link2, Server } from "lucide-react";
import { useTranslations } from "next-intl";
import FormDialog from "@/components/console/form-dialog";
import IconTile from "@/components/console/icon-tile";
import { useErrorToast } from "@/components/console/use-error-toast";
import { parseConnectInvite } from "@/lib/connect/protocol";
import { isActionFail } from "@/lib/http/action-result";
import { CONNECT_LABEL_MAX } from "@/schemas/connect";
import type { ConnectSyncOutcome } from "@/types/connect";
import { joinConnectLinkAction } from "../_action";
import { inviteTarget } from "./connect-view";

const BLOCKED = "CONNECT_URL_BLOCKED";

export default function ConnectJoinDialog({
  state,
  onJoined,
}: {
  state: ReturnType<typeof useOverlayState>;
  onJoined: (outcome: ConnectSyncOutcome) => void;
}) {
  const t = useTranslations("HubConnect.join");
  const showError = useErrorToast();
  const [invite, setInvite] = useState("");
  const [label, setLabel] = useState("");
  const [internal, setInternal] = useState(false);
  const [requireNoLogging, setRequireNoLogging] = useState(false);
  const [requireNoPii, setRequireNoPii] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [pending, start] = useTransition();
  const parsed = parseConnectInvite(invite);
  const target = parsed ? inviteTarget(parsed.url) : null;
  const typed = invite.trim().length > 0;
  const needsPrivate = Boolean(target) && (blocked || !target!.secure || target!.privateAddress);

  function change(next: string) {
    setInvite(next);
    setBlocked(false);
    setInternal(false);
  }

  function join(close: () => void) {
    start(async () => {
      const result = await joinConnectLinkAction({ invite, label, internal, requireNoLogging, requireNoPii });
      if (isActionFail(result)) {
        if (result.error === BLOCKED) setBlocked(true);
        else showError(result.error);
        return;
      }
      onJoined(result);
      toast(t("joined", { label: result.link.label, count: result.link.accounts.length }), { variant: "success" });
      close();
    });
  }

  return (
    <FormDialog
      state={state}
      icon={Cable}
      title={t("title")}
      description={t("description")}
      submitLabel={t("submit")}
      submitIcon={<Cable size={16} aria-hidden />}
      pending={pending}
      isSubmitDisabled={!target || (needsPrivate && !internal)}
      onSubmit={join}
    >
      {target ? (
        <Card variant="secondary" className="flex-row items-center">
          <IconTile icon={Server} tone={needsPrivate ? "warning" : "success"} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium break-words text-foreground">{target.host}</p>
            <p className="text-xs text-muted">{t("recognized", { secure: String(target.secure) })}</p>
          </div>
          <Button size="sm" variant="ghost" isDisabled={pending} onPress={() => change("")}>
            {t("change")}
          </Button>
        </Card>
      ) : (
        <TextField fullWidth value={invite} onChange={change} isDisabled={pending} isInvalid={typed} isRequired autoFocus>
          <Label>{t("invite")}</Label>
          <InputGroup fullWidth>
            <InputGroup.Prefix>
              <Link2 size={16} aria-hidden />
            </InputGroup.Prefix>
            <InputGroup.Input placeholder={t("placeholder")} autoComplete="off" spellCheck={false} />
          </InputGroup>
          <Description>{t("inviteHint")}</Description>
          <FieldError>{t("inviteInvalid")}</FieldError>
        </TextField>
      )}
      <TextField fullWidth value={label} onChange={setLabel} isDisabled={pending} maxLength={CONNECT_LABEL_MAX}>
        <Label>{t("label")}</Label>
        <Input autoComplete="off" placeholder={target?.host} />
        <Description>{t("labelHint")}</Description>
      </TextField>
      <Switch isSelected={requireNoLogging} onChange={setRequireNoLogging} isDisabled={pending}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label>{t("noLogging")}</Label>
        </Switch.Content>
        <Description>{t("noLoggingHint")}</Description>
      </Switch>
      <Switch isSelected={requireNoPii} onChange={setRequireNoPii} isDisabled={pending}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label>{t("noPii")}</Label>
        </Switch.Content>
        <Description>{t("noPiiHint")}</Description>
      </Switch>
      {needsPrivate ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content className="min-w-0 gap-3">
            <div>
              <Alert.Title>{t("privateTitle")}</Alert.Title>
              <Alert.Description>{t("privateHint", { secure: String(target?.secure ?? true) })}</Alert.Description>
            </div>
            <Switch isSelected={internal} onChange={setInternal} isDisabled={pending}>
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <Label>{t("privateAllow")}</Label>
              </Switch.Content>
            </Switch>
          </Alert.Content>
        </Alert>
      ) : null}
    </FormDialog>
  );
}
