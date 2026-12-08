import { useId, type InputHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { DIAL_CODES, countryName } from '../../lib/dialCodes'
import { TextInput } from './inputs'

export function CountryInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  const { i18n } = useTranslation()
  const options = DIAL_CODES.map(({ country }) => ({ value: countryName(country, 'en'), label: countryName(country, i18n.language) }))
    .sort((a, b) => a.label.localeCompare(b.label, i18n.language))
  return <>
    <TextInput {...props} autoComplete="off" maxLength={100} list={id} />
    <datalist id={id}>{options.map(({ value, label }) => <option key={value} value={value} label={label} />)}</datalist>
  </>
}
