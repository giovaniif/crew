import { useEffect, useMemo, useState } from "react";
import { encode } from "uqr";
import type { MobileStatus } from "@/shared/api";
import { inMobileApp, mobileHost, mobileLink, type PhoneTarget, phonePageLink, phoneState, testFlightLink } from "@/shared/lib";
import { CopyButton, Group, Icon, PHONE, Row, SelectPicker } from "@/shared/ui";

const TYPED = "yard.mobileHost";

export const needsPhoneSetup = (mobile: MobileStatus, hostMobile: Record<string, MobileStatus>) =>
  !mobile.configured && !Object.values(hostMobile).some((m) => m?.configured) && !inMobileApp();

export function MobileSetupButton({ mobile, hostMobile, open }: { mobile: MobileStatus; hostMobile: Record<string, MobileStatus>; open(): void }) {
  if (!needsPhoneSetup(mobile, hostMobile)) return null;
  return (
    <button type="button" className="btn-icon mobile-setup-button" aria-label="Set up iPhone app" title="Set up iPhone app" onClick={open}>
      <Icon d={PHONE} size={16} />
    </button>
  );
}

function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: "M", border: 2 });
    let d = "";
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg className="phone-qr-code" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} data-href={text} shapeRendering="crispEdges">
      <rect width={size} height={size} />
      <path d={path} />
    </svg>
  );
}

export function MobileSetup({ mobile, targets }: { mobile: MobileStatus; targets: PhoneTarget[] }) {
  const [typed, setTyped] = useState(() => localStorage.getItem(TYPED) ?? "");
  const [choice, setChoice] = useState(0);
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const typedHost = mobileHost(typed);
  const at = Math.min(choice, targets.length - 1);
  const picked = targets[at];
  const custom = editing || !picked;
  const origin = custom ? typedHost : picked.origin;
  const status = custom ? mobile : picked.status;
  const link = origin ? mobileLink(origin) : null;
  const state = phoneState(status, now);
  const invite = testFlightLink(mobile.testFlightUrl ?? picked?.status.testFlightUrl ?? undefined);
  const page = origin ? phonePageLink(origin, invite) : null;
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const where = origin ? new URL(origin).host : "";

  const type = (value: string) => {
    setTyped(value);
    if (mobileHost(value)) localStorage.setItem(TYPED, value.trim());
  };

  return (
    <Group
      title="Crew for iPhone"
      className="mobile-setup"
      action={
        <span className={`phone-state phone-state-${state.kind}`} role="status">
          <span className="dot" />
          {state.text}
        </span>
      }
    >
      <div className="page-row mobile-setup-body">
        {page && !touch && (
          <figure className="phone-qr">
            <QrCode text={page} label={`QR code that opens Crew on your iPhone with ${where}`} />
            <figcaption className="muted small">Scan with the iPhone Camera</figcaption>
          </figure>
        )}
        <ol className="login-steps">
          <li>
            {invite ? (
              <a className="btn-primary login-open" href={invite} target="_blank" rel="noreferrer">
                Install with TestFlight
              </a>
            ) : (
              <>
                Install the app from TestFlight. <span className="muted">Apple emailed you the invitation.</span>
              </>
            )}
          </li>
          <li>Turn on Tailscale, or your private network, on the iPhone.</li>
          <li>
            {!link ? (
              <>Enter the address you open this host at, below.</>
            ) : touch ? (
              <a className="btn login-open mobile-open" href={link}>
                Open in Crew
              </a>
            ) : (
              <>
                Scan the code. Crew opens with <strong>{where}</strong> filled in.
              </>
            )}
          </li>
          {status?.push && !editing && (!custom || !typed) && (
            <li>
              In the app's settings, turn on <strong>Notify me</strong> and <strong>Background alerts</strong>.
            </li>
          )}
        </ol>
      </div>
      {!custom && targets.length > 1 && (
        <Row title="Host">
          <SelectPicker label="Host for the phone" value={at} options={targets.map((t, value) => ({ value, label: t.hostName }))} onChange={setChoice} />
        </Row>
      )}
      {custom ? (
        <Row
          title="Address the phone can reach"
          detail={!picked && <>None of your hosts lists one yet. It is the one in the host's YARD_ALLOW_ORIGIN, such as its Tailscale name.</>}
          below={
            <>
              <input
                id="mobile-host"
                className="field"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Address the phone can reach"
                placeholder="https://your-host.ts.net"
                value={typed}
                onChange={(e) => type(e.target.value)}
              />
              {typed && !typedHost && (
                <p className="warn small">Use an https address without a path or login. Localhost and 127.0.0.1 point to the phone itself.</p>
              )}
            </>
          }
        >
          {picked && (
            <button type="button" className="btn-text" onClick={() => setEditing(false)}>
              Use {picked.hostName}’s address
            </button>
          )}
        </Row>
      ) : (
        <Row title="Address" detail={<code title={origin ?? ""}>{origin}</code>}>
          <CopyButton text={origin ?? ""} label="Copy address" />
          <button
            type="button"
            className="btn"
            onClick={() => {
              setEditing(true);
              if (!typed && origin) setTyped(origin);
            }}
          >
            Change
          </button>
        </Row>
      )}
    </Group>
  );
}
