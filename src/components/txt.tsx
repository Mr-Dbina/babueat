import { Text, type TextProps } from 'react-native';
import { colors, fonts } from '@/theme';

type Props = TextProps & { weight?: keyof typeof fonts; size?: number; color?: string };

export function Txt({ weight = 'medium', size = 16, color = colors.ink, style, ...props }: Props) {
  return <Text style={[{ fontFamily: fonts[weight], fontSize: size, color }, style]} {...props} />;
}
