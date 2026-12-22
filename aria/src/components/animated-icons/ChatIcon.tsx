import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ChatIconProps extends AnimatedIconProps {}

export function ChatIcon(props: ChatIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="chat"
            markup={"<path class=\"c-bb\" d=\"M4 5h16v11h-8.5L7 20v-4H4z\"/><circle class=\"c-d fc\" cx=\"8.5\" cy=\"10.5\" r=\"1\"/><circle class=\"c-d fc\" style=\"--d:.15s\" cx=\"12\" cy=\"10.5\" r=\"1\"/><circle class=\"c-d fa\" style=\"--d:.3s\" cx=\"15.5\" cy=\"10.5\" r=\"1\"/>"}
        />
    );
}
