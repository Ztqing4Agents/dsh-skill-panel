/**
 * Ambient declarations for the host UI primitives this plugin imports from
 * `@deepseek-ai/dsh-client-ui-primitives/client`. The real package is a browser module
 * whose own imports do not resolve during type checking; these declarations cover the
 * 43 exports actually imported by `src/client/**` (39 components + 4 helpers).
 * This is an ambient script file: it has no top-level import or export.
 */

declare namespace DshSkillPanelHost {
  type Disposer = () => void;

  interface SlotService {
    inject(name: string, callback: () => Disposer | void): Disposer;
    register(registration: Record<string, unknown>, component: unknown): Disposer;
  }

  interface LocaleService {
    register(namespace: string, dictionary: Record<string, Record<string, string>>): Disposer;
    bind(namespace: string): (key: string, params?: Record<string, unknown>) => string;
    getLocale(): { active?: string } | undefined;
    subscribe(listener: () => void): Disposer;
  }

  interface UiWorkspaceService {
    startSession(draft?: unknown, options?: Record<string, unknown>): unknown;
  }

  interface HostContext {
    readonly slots: SlotService;
    readonly locale: LocaleService;
    readonly uiWorkspace?: UiWorkspaceService | null;
    effect(callback: () => Disposer | void, label?: string): Disposer;
  }
}

declare module '*.css' {
  const content: string;
  export default content;
}

declare module '@deepseek-ai/dsh-client-ui-primitives/client' {
  type PrimitiveProps = Record<string, unknown> & { children?: import('react').ReactNode };
  type PrimitiveComponent = (props: PrimitiveProps) => import('react').ReactElement | null;

  export const Button: PrimitiveComponent;
  export const DetailDocument: PrimitiveComponent;
  export const FailureNotice: PrimitiveComponent;
  export const IconAgentPresetOutlineRegular: PrimitiveComponent;
  export const IconArrowBigUpOutlineRegular: PrimitiveComponent;
  export const IconCheckOutlineRegular: PrimitiveComponent;
  export const IconChevronDownOutlineRegular: PrimitiveComponent;
  export const IconChevronLeftOutlineMedium: PrimitiveComponent;
  export const IconChevronRightOutlineRegular: PrimitiveComponent;
  export const IconCloseFillRegular: PrimitiveComponent;
  export const IconCloseOutlineRegular: PrimitiveComponent;
  export const IconDisableOutlineRegular: PrimitiveComponent;
  export const IconDownloadOutlineRegular: PrimitiveComponent;
  export const IconEllipsisOutlineRegular: PrimitiveComponent;
  export const IconEnableFillMedium: PrimitiveComponent;
  export const IconEyeOffOutlineRegular: PrimitiveComponent;
  export const IconEyeOutlineRegular: PrimitiveComponent;
  export const IconFlatListOutlineRegular: PrimitiveComponent;
  export const IconLinkOutlineRegular: PrimitiveComponent;
  export const IconPlusOutlineRegular: PrimitiveComponent;
  export const IconRefreshOutlineRegular: PrimitiveComponent;
  export const IconSearchOutlineRegular: PrimitiveComponent;
  export const IconSlidersTwoOutlineRegular: PrimitiveComponent;
  export const IconSkillOutlineRegular: PrimitiveComponent;
  export const IconTrashOutlineRegular: PrimitiveComponent;
  export const IconWarningOutlineRegular: PrimitiveComponent;
  export const Input: PrimitiveComponent;
  export const MarkdownText: PrimitiveComponent;
  export const Menu: PrimitiveComponent;
  export const MenuItemButton: PrimitiveComponent;
  export const Modal: PrimitiveComponent;
  export const Pill: PrimitiveComponent;
  export const PluginArtworkDefault: PrimitiveComponent;
  export const SegmentedTabs: PrimitiveComponent;
  export const StateDot: PrimitiveComponent;
  export const Switch: PrimitiveComponent;
  export const Tag: PrimitiveComponent;
  export const Toast: PrimitiveComponent;
  export const Tooltip: PrimitiveComponent;
  export function detailDocumentState(input: { status: 'loading' } | { status: 'ready'; markdown: string }): unknown;
  export function fileSizeText(bytes: number): string;
  export function useDetailDocumentLabels(labels: Record<string, string>): unknown;
  export interface RetryNotice {
    message?: string;
    retryBusy?: boolean;
    retryFailed?: boolean;
    onRetry?: () => void;
  }
  export function useRetryNotice(message: string | undefined, loading: boolean, onRetry: () => void): RetryNotice;
}
