import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface NeuralIconProps extends AnimatedIconProps {}

export function NeuralIcon(props: NeuralIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="neural"
            markup={"<path class=\"n-l\" style=\"stroke-width:1.25\" d=\"M5 6l7 3M5 12l7-3M5 12l7 3M5 18l7-3M5 6l7 9M5 18l7-9M12 9l7 3M12 15l7-3\"/><circle class=\"n-n fc\" cx=\"5\" cy=\"6\" r=\"1.8\"/><circle class=\"n-n fc\" style=\"--d:.1s\" cx=\"5\" cy=\"12\" r=\"1.8\"/><circle class=\"n-n fc\" style=\"--d:.2s\" cx=\"5\" cy=\"18\" r=\"1.8\"/><circle class=\"n-n fa\" style=\"--d:.3s\" cx=\"12\" cy=\"9\" r=\"1.8\"/><circle class=\"n-n fa\" style=\"--d:.4s\" cx=\"12\" cy=\"15\" r=\"1.8\"/><circle class=\"n-n fc\" style=\"--d:.5s\" cx=\"19\" cy=\"12\" r=\"1.8\"/>"}
        />
    );
}
