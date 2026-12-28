// Security alerting. The destination is optional: if no webhook URL is
// configured the alert is logged and the call returns without sending.
// Configure SECURITY_ALERT_WEBHOOK_URL (or SLACK_WEBHOOK_URL) in the
// environment to route alerts to a real destination.

export type AlertSeverity = "info" | "warning" | "critical";

export type SecurityAlert = {
  severity: AlertSeverity;
  title: string;
  detail?: string;
  metadata?: Record<string, unknown>;
};

export function alertDestination(): string | null {
  const url = process.env.SECURITY_ALERT_WEBHOOK_URL || process.env.SLACK_WEBHOOK_URL;
  return url && url.trim() ? url.trim() : null;
}

export async function sendSecurityAlert(alert: SecurityAlert): Promise<{ sent: boolean; reason?: string }> {
  const destination = alertDestination();
  const payload = {
    text: `[${alert.severity.toUpperCase()}] ${alert.title}${alert.detail ? " - " + alert.detail : ""}`,
    severity: alert.severity,
    title: alert.title,
    detail: alert.detail ?? null,
    metadata: alert.metadata ?? null,
    at: new Date().toISOString(),
  };
  if (!destination) {
    console.warn("[alert] no destination configured; alert logged only", JSON.stringify(payload));
    return { sent: false, reason: "no_destination" };
  }
  try {
    const res = await fetch(destination, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.error("[alert] destination returned", res.status, res.statusText);
      return { sent: false, reason: `http_${res.status}` };
    }
    return { sent: true };
  } catch (e) {
    console.error("[alert] failed to send", e instanceof Error ? e.message : e);
    return { sent: false, reason: "network_error" };
  }
}
