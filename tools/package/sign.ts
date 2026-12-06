// @electron/packager 的 osxSign 参数（local 档：临时签名加 Hardened Runtime）。X0-01 实测过的每一处：
// - 只签 Mach-O 和包目录：osx-sign 默认把 .pak、.dat 这类数据文件也签一遍，偶发 “No such file”；数据文件本来就由所在包的 CodeResources 封存。
// - identityValidation 必须关：开着时 osx-sign 用 security find-identity 按子串找身份，'-' 会匹配到钥匙串里的真实身份（不碰钥匙串）。
// - 不在 .app 包里的可执行文件，codesign 默认用“文件名-哈希”当签名标识；系统授权按标识认程序，所以给它们一个跟着 bundle id（含变体）走的固定标识。
// - 不加时间戳（临时签名没有时间戳服务可用）。
import fs from 'node:fs';
import type { AppNames, BundleConfig, Role } from './config.js';
import { isMachO, roleOf } from './entitlements.js';

export function isCodeToSign(file: string): boolean {
  const stat = fs.lstatSync(file);
  if (stat.isDirectory()) return true;
  return stat.isFile() && isMachO(file);
}

// @electron/packager 的 osxSign 选项里本模块用到的部分。不直接引它的类型：它的类型文件引了 @types/debug，仓库没装也不该为这个加依赖，
// 参数的形状靠这里的单元测试和实际打一次包（P1-24 任务 10）核对。
export interface PerFileSignOptions {
  hardenedRuntime: boolean;
  entitlements: string;
  timestamp: string;
  additionalArguments?: string[];
}

export interface OsxSignOptions {
  identity: string;
  identityValidation: boolean;
  preAutoEntitlements: boolean;
  continueOnError: boolean;
  ignore: (file: string) => boolean;
  optionsForFile: (file: string) => PerFileSignOptions;
}

export interface SignInput {
  config: BundleConfig;
  names: AppNames;
  entitlementFiles: Readonly<Record<Role, string>>;
  onSign?: (role: Role, file: string) => void;
}

export function osxSignOptions(input: SignInput): OsxSignOptions {
  const { config, names, entitlementFiles, onSign } = input;
  const identifiers: Partial<Record<Role, string>> = { node: `${names.bundleId}.node`, helper: `${names.bundleId}.product-helper` };
  return {
    identity: '-',
    identityValidation: false,
    preAutoEntitlements: false,
    continueOnError: false,
    ignore: (file: string) => !isCodeToSign(file),
    optionsForFile: (file: string) => {
      const role = roleOf(file, config.layout);
      onSign?.(role, file);
      const identifier = identifiers[role];
      return {
        hardenedRuntime: config.modes.local.hardenedRuntime,
        entitlements: entitlementFiles[role],
        timestamp: 'none',
        ...(identifier === undefined ? {} : { additionalArguments: ['--identifier', identifier] }),
      };
    },
  };
}
