import { EMERGENCY_NUMBERS } from "@/lib/safety-notice";

const NUMBER = new RegExp(`(${EMERGENCY_NUMBERS.map((e) => e.number).join("|")})`);

/**
 * A safety sentence with its emergency numbers as links a phone can dial.
 *
 * Takes the text rather than composing it, so the words stay the ones in
 * lib/safety-notice.ts; only the numbers become tappable.
 */
export function EmergencyText({ text }: { text: string }) {
  return (
    <>
      {text.split(NUMBER).map((part, i) =>
        i % 2 === 1
          ? <a key={i} href={`tel:${part}`} className="font-semibold underline">{part}</a>
          : part,
      )}
    </>
  );
}
