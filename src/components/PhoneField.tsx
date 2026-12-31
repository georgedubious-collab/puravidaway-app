import { OTHER_CODE, PHONE_COUNTRIES, codeField } from "@/lib/phone";

/**
 * A phone number with a country code picker (src/lib/phone.ts): a plain <select> of common codes
 * next to the number. The select is sent as `<name>_code` and the server joins the two
 * (joinPhone). Travellers get a "no code" choice (`optional`); drivers get Costa Rica preselected.
 * A number typed with its own "+" is kept as typed. Works in server and client components:
 * pass `code`/`onCode` and `number`/`onNumber` to control it, or `defaultCode`/`defaultNumber`.
 *
 * The label belongs to the number field only (`id`); the select has its own name, "Country code".
 */
export function PhoneField({
  id,
  name,
  lang,
  label,
  hint,
  optional = false,
  required = false,
  code,
  onCode,
  defaultCode,
  number,
  onNumber,
  defaultNumber,
  placeholder,
  labelClassName,
  inputClassName,
  invalid,
  describedBy,
  error,
}: {
  id: string;
  name: string;
  lang: "en" | "es";
  label: React.ReactNode;
  hint?: React.ReactNode;
  /** Travellers: the first choice is "no code" (the number is kept as typed). */
  optional?: boolean;
  required?: boolean;
  code?: string;
  onCode?: (code: string) => void;
  defaultCode?: string;
  number?: string;
  onNumber?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  defaultNumber?: string;
  placeholder?: string;
  labelClassName?: string;
  inputClassName: string;
  invalid?: boolean;
  describedBy?: string;
  error?: React.ReactNode;
}) {
  const es = lang === "es";
  const controlled = code !== undefined;
  // The caller's field style, without its full width: the two sit side by side.
  const look = inputClassName.replace(/(^|\s)w-full(?=\s|$)/g, " ");
  return (
    <div>
      <label htmlFor={id} className={labelClassName}>
        {label}
        {hint}
      </label>
      <div className="flex gap-2">
        <select
          name={codeField(name)}
          aria-label={es ? "Código de país" : "Country code"}
          {...(controlled ? { value: code, onChange: (e) => onCode?.(e.target.value) } : { defaultValue: defaultCode ?? (optional ? "" : "+506") })}
          className={`${look} w-[7.5rem] shrink-0 px-2`}
        >
          {optional && <option value="">{es ? "Código" : "Code"}</option>}
          {PHONE_COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} {es ? c.es : c.en}
            </option>
          ))}
          <option value={OTHER_CODE}>{es ? "Otro (escriba +…)" : "Other (type +…)"}</option>
        </select>
        <input
          id={id}
          name={name}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required={required}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          {...(number !== undefined ? { value: number, onChange: onNumber } : { defaultValue: defaultNumber ?? "" })}
          className={`${look} min-w-0 flex-1`}
        />
      </div>
      {error}
    </div>
  );
}
