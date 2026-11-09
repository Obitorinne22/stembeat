// Name (required), last name (optional) and nickname (required). Used by sign-up, onboarding and profile edit.
import { normalizeUsername, USERNAME_RE } from '@/lib/auth';
import { Field } from './Form';

export type NameValues = { firstName: string; lastName: string; username: string };

export function ProfileFields({
  value,
  onChange,
  showErrors,
}: {
  value: NameValues;
  onChange: (v: NameValues) => void;
  showErrors: boolean;
}) {
  const usernameBad = value.username !== '' && !USERNAME_RE.test(value.username);
  return (
    <>
      <Field
        label="Имя"
        value={value.firstName}
        onChangeText={(firstName) => onChange({ ...value, firstName })}
        placeholder="Как тебя зовут"
        autoComplete="given-name"
        textContentType="givenName"
        maxLength={40}
        error={showErrors && !value.firstName.trim() ? 'Напиши имя' : null}
      />
      <Field
        label="Фамилия"
        optional
        value={value.lastName}
        onChangeText={(lastName) => onChange({ ...value, lastName })}
        placeholder="Можно не указывать"
        autoComplete="family-name"
        textContentType="familyName"
        maxLength={40}
      />
      <Field
        label="Никнейм"
        prefix="@"
        value={value.username}
        onChangeText={(v) => onChange({ ...value, username: normalizeUsername(v) })}
        placeholder="nickname"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        maxLength={24}
        hint="По нему тебя найдут на сцене. Латиница, цифры, точка и _"
        error={
          usernameBad || (showErrors && !value.username)
            ? 'От 3 до 24 символов: латиница, цифры, точка или _'
            : null
        }
      />
    </>
  );
}
