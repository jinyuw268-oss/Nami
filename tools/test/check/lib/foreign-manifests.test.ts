import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCargoDependencies, readSwiftDependencies, type ForeignDependency } from '../../../check/lib/foreign-manifests.js';

function brief(found: readonly ForeignDependency[]): string[] {
  return found.map((dep) => `${dep.name}|${dep.exact ? dep.version : 'x'}|${dep.line}`);
}

const SWIFT = [
  '// swift-tools-version: 6.0',
  'import PackageDescription',
  '// .package(url: "https://example.test/commented.git", exact: "9.9.9")',
  '/* .package(url: "https://example.test/block.git", exact: "9.9.9") */',
  'let package = Package(',
  '  name: "helper",',
  '  dependencies: [',
  '    .package(url: "https://example.test/a.git", exact: "1.0.0"),',
  '    .package(url: "https://example.test/b.git", from: "1.2.0"),',
  '    .package(url: "https://example.test/c.git", .upToNextMinor(from: "1.2.0")),',
  '    .package(url: "https://example.test/d.git", branch: "main"),',
  '    .package(url: "https://example.test/e.git", revision: "abc123"),',
  '    .package(url: "https://example.test/f.git", "1.0.0"..<"2.0.0"),',
  '    .package(',
  '      url: "https://example.test/g.git",',
  '      .exact("3.1.4")',
  '    ),',
  '    .package(path: "../local"),',
  '  ]',
  ')',
  '',
].join('\n');

test('[CR-25] Swift：只有 exact 是精确的；from、upToNextMinor、branch、revision、区间、本地路径都不是；注释里的不算，字符串里的 // 不当注释', () => {
  assert.deepEqual(brief(readSwiftDependencies(SWIFT)), [
    'https://example.test/a.git|1.0.0|8',
    'https://example.test/b.git|x|9',
    'https://example.test/c.git|x|10',
    'https://example.test/d.git|x|11',
    'https://example.test/e.git|x|12',
    'https://example.test/f.git|x|13',
    'https://example.test/g.git|3.1.4|14',
    '../local|x|18',
  ]);
  const second = readSwiftDependencies(SWIFT)[1];
  assert.equal(second?.spec, 'from: "1.2.0"');
});

test('[CR-25] Swift：dependencies 为空，或者没有 .package( 调用，就没有依赖', () => {
  assert.deepEqual(readSwiftDependencies('let package = Package(name: "x", dependencies: [], targets: [])\n'), []);
  assert.deepEqual(readSwiftDependencies(''), []);
});

const CARGO = [
  '# comment',
  '[package]',
  'name = "helper"',
  'version = "0.0.0"',
  '',
  '[dependencies]',
  'serde = "1.0.190"',
  'libc = "=0.2.150"   # 精确',
  'rand = { version = "=0.8.5", features = ["std"] }',
  'local = { path = "../local" }',
  'shared.workspace = true',
  'inherit = { workspace = true }',
  'tokio = { git = "https://example.test/tokio" }',
  '',
  '[dev-dependencies]',
  'tempfile = "=3.9.0"',
  '',
  "[target.'cfg(windows)'.dependencies]",
  'windows = "=0.52.0"',
  '',
  '[dependencies.regex]',
  'version = "=1.10.2"',
  '',
  '[build-dependencies.cc]',
  'version = "1.0.83"',
  '',
  '[workspace.dependencies]',
  'anyhow = "=1.0.75"',
  '',
  '[features]',
  'default = []',
  '',
].join('\n');

test('[CR-25] Cargo：只有 "=x.y.z" 是精确的；git 不是；path 与 workspace 继承不算第三方；[package] 的 version 不是依赖；各种依赖表都读', () => {
  assert.deepEqual(brief(readCargoDependencies(CARGO)), [
    'serde|x|7',
    'libc|0.2.150|8',
    'rand|0.8.5|9',
    'tokio|x|13',
    'tempfile|3.9.0|16',
    'windows|0.52.0|19',
    'regex|1.10.2|21',
    'cc|x|24',
    'anyhow|1.0.75|28',
  ]);
});

test('[CR-25] Cargo：没有依赖表，或者依赖表是空的，就没有依赖', () => {
  assert.deepEqual(readCargoDependencies('[package]\nname = "x"\nversion = "0.0.0"\n'), []);
  assert.deepEqual(readCargoDependencies('[dependencies]\n'), []);
});
