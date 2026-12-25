// Name (required) and nickname (required); the profile editor also shows an optional last name.
import { Field } from './Form';
import { UsernameField } from './UsernameField';
import { tr } from '@/lib/i18n';

export type NameValues = {
  firstName: string;
  lastName: string;
  username: string;
};

export function ProfileFields({
  value,
  onChange,
  showErrors,
  withLastName = false,
}: {
  value: NameValues;
  onChange: (v: NameValues) => void;
  showErrors: boolean;
  /** Sign-up and onboarding ask only for name + nickname; the profile editor also offers an optional last name. */
  withLastName?: boolean;
}) {
  return (
    <>
      <Field
        label={tr('Имя')}
        value={value.firstName}
        onChangeText={(firstName) => onChange({ ...value, firstName })}
        placeholder={tr('Как тебя зовут')}
        autoComplete="given-name"
        textContentType="givenName"
        maxLength={40}
        error={showErrors && !value.firstName.trim() ? tr('Напиши имя') : null}
      />
      {withLastName && (
        <Field
          label={tr('Фамилия')}
          optional
          value={value.lastName}
          onChangeText={(lastName) => onChange({ ...value, lastName })}
          placeholder={tr('Можно не указывать')}
          autoComplete="family-name"
          textContentType="familyName"
          maxLength={40}
        />
      )}
      <UsernameField
        value={value.username}
        onChange={(username) => onChange({ ...value, username })}
        showErrors={showErrors}
      />
    </>
  );
}
