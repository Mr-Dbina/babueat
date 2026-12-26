import { Button } from '@/components/button';
import { Sheet } from '@/components/sheet';
import { Txt } from '@/components/txt';
import { colors } from '@/theme';

type Props = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
};

/** UI-5: replaces the system alert when the user has to choose. */
export function DecisionSheet({ visible, title, message, confirmLabel, cancelLabel, onConfirm, onCancel }: Props) {
  return (
    <Sheet visible={visible} onClose={onCancel} title={title}>
      <Txt color={colors.mute} style={{ paddingHorizontal: 4 }}>{message}</Txt>
      <Button label={confirmLabel} onPress={onConfirm} disabled={!visible} />
      <Button label={cancelLabel} onPress={onCancel} variant="link" />
    </Sheet>
  );
}
