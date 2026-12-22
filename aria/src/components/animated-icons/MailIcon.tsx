import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface MailIconProps extends AnimatedIconProps {}

export function MailIcon(props: MailIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="mail"
            markup={"<path d=\"M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7\"/><path class=\"ml-l\" d=\"M7 13V6.5A1 1 0 0 1 8 5.5h8a1 1 0 0 1 1 1V13M9.5 8.5h5\"/><path class=\"ml-f ac\" d=\"M3 7h18l-9 6.5z\"/><circle class=\"ml-d fa\" cx=\"20.5\" cy=\"4.5\" r=\"2.4\"/>"}
        />
    );
}
