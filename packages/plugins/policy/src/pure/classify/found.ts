// Intermediate results classified: ClassifiedAction Plus a few facts that are to be determined (ceiling floors, software, external tool server ratio, website resolution, addresses).
// Write policy.decided Only action.
import type { ActionCategory, AppIdentity, ClassifiedAction, GrantScope, Layer, McpServerId } from '@product/protocol';

export interface Found {
  readonly action: ClassifiedAction;
  /** Layer of action; no layer of collaboration tool type, not floor ceiling (4.2 step 2 and step 2).*/
  readonly layer?: Layer;
  readonly app?: AppIdentity;
  readonly mcpServer?: McpServerId;
  readonly configHash?: string;
  readonly plugin?: { readonly providerId: string; readonly tool: string };
  /** Web action: which channel (browser, filter agent); address to be analysed (5.2).*/
  readonly site?: { readonly channel: 'browser' | 'proxy'; readonly resolved?: string };
  /** Rules of death: never_app, scheme Is the bottom line rejected; outward_app Third floor, subject to software rigour (10.3).*/
  readonly rule?: 'never_app' | 'scheme' | 'outward_app';
  /** Press the "Default File First" and just say no, "Full Open" and no check the tabular.*/
  readonly guarded?: true;
  /** No approval, no direct refusal (no ancillary procedures in 9.1: cover, no console, no rights-making objectives).*/
  readonly deny?: true;
  /** What category of orders are authorized after authorization of the request for competence (7.3): the order for application is classified as 3.5.*/
  readonly grantAs?: ActionCategory;
  /** Options narrow (in)every_action The software is only for "one time only," 10.2.*/
  readonly scopes?: readonly GrantScope[];
}
