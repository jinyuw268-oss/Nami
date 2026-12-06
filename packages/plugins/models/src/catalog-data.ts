// By catalog/embed.mjs From catalog/providers.json Generate, without hand-change; change the catalogue providers.json Regeneration.
import type { JsonValue } from '@product/protocol';

export const BUNDLED_CATALOG: JsonValue = {
  "catalogVersion": "2026.11.12-2",
  "checkedAt": "2026-11-12",
  "providers": [
    {
      "id": "deepseek",
      "displayName": "DeepSeek",
      "kind": "cloud",
      "brand": "deepseek",
      "defaultAvatar": "builtin.deepseek",
      "keyHelpUrl": "https://platform.deepseek.com/api_keys",
      "endpoints": [
        {
          "wireFormat": "anthropic_messages",
          "baseUrl": "https://api.deepseek.com/anthropic",
          "recommended": true,
          "compat": {
            "anthropicVersion": null,
            "cacheBreakpoints": false
          }
        },
        {
          "wireFormat": "openai_chat",
          "baseUrl": "https://api.deepseek.com",
          "compat": {
            "systemRole": "system",
            "maxTokensField": "max_tokens",
            "parallelToolCalls": "omit",
            "reasoningField": "reasoning_content"
          }
        }
      ],
      "auth": "api_key",
      "discovery": true,
      "models": [
        {
          "modelId": "deepseek-flash",
          "displayName": "DeepSeek Flash",
          "caps": {
            "contextWindow": 1048576,
            "maxOutputTokens": 393216,
            "input": {
              "images": true,
              "imageTypes": [
                "image/jpeg",
                "image/png",
                "image/gif",
                "image/webp"
              ],
              "maxImageEdgePx": null,
              "maxImageBytes": 33554432
            },
            "tools": {
              "supported": true,
              "parallel": true,
              "choice": true
            },
            "reasoning": {
              "supported": true,
              "canTurnOff": true,
              "efforts": [
                "low",
                "high",
                "max"
              ],
              "defaultEffort": "high",
              "streams": "full",
              "replay": "all_turns"
            },
            "caching": "auto",
            "streamUsage": true
          }
        },
        {
          "modelId": "deepseek-v4-pro",
          "displayName": "DeepSeek V4 Pro",
          "caps": {
            "contextWindow": 1048576,
            "maxOutputTokens": 393216,
            "input": {
              "images": false
            },
            "tools": {
              "supported": true,
              "parallel": true,
              "choice": true
            },
            "reasoning": {
              "supported": true,
              "canTurnOff": true,
              "efforts": [
                "low",
                "high",
                "max"
              ],
              "defaultEffort": "high",
              "streams": "full",
              "replay": "all_turns"
            },
            "caching": "auto",
            "streamUsage": true
          }
        }
      ],
      "priceHints": [
        {
          "model": {
            "catalogProvider": "deepseek",
            "modelId": "deepseek-flash"
          },
          "currency": "USD",
          "perMTok": {
            "input": 300000,
            "output": 1200000,
            "cacheRead": 6000
          },
          "timeOfDay": {
            "utcOffset": "+08:00",
            "basePermille": 500,
            "windows": [
              {
                "weekdays": [
                  1,
                  2,
                  3,
                  4,
                  5
                ],
                "from": "09:00",
                "to": "12:00",
                "permille": 1000
              },
              {
                "weekdays": [
                  1,
                  2,
                  3,
                  4,
                  5
                ],
                "from": "14:00",
                "to": "18:00",
                "permille": 1000
              }
            ]
          },
          "source": {
            "kind": "catalog",
            "sourceId": "deepseek-pricing-page",
            "version": "2026-11-11",
            "note": "英文定价页 https://api-docs.deepseek.com/quick_start/pricing 的美元价，2026-11-11 访问（研究笔记 docs/research/15 第 8.3 节）；perMTok 是高峰价，其余时段半价；法定节假日全天空闲，这里表达不了，按高峰估"
          }
        },
        {
          "model": {
            "catalogProvider": "deepseek",
            "modelId": "deepseek-v4-pro"
          },
          "currency": "USD",
          "perMTok": {
            "input": 1320000,
            "output": 3960000,
            "cacheRead": 44000
          },
          "timeOfDay": {
            "utcOffset": "+08:00",
            "basePermille": 500,
            "windows": [
              {
                "weekdays": [
                  1,
                  2,
                  3,
                  4,
                  5
                ],
                "from": "09:00",
                "to": "12:00",
                "permille": 1000
              },
              {
                "weekdays": [
                  1,
                  2,
                  3,
                  4,
                  5
                ],
                "from": "14:00",
                "to": "18:00",
                "permille": 1000
              }
            ]
          },
          "source": {
            "kind": "catalog",
            "sourceId": "deepseek-pricing-page",
            "version": "2026-11-11",
            "note": "英文定价页 https://api-docs.deepseek.com/quick_start/pricing 的美元价，2026-11-11 访问（研究笔记 docs/research/15 第 8.3 节）；perMTok 是高峰价，其余时段半价；法定节假日全天空闲，这里表达不了，按高峰估"
          }
        },
        {
          "model": {
            "catalogProvider": "deepseek",
            "modelId": "deepseek-flash"
          },
          "currency": "CNY",
          "perMTok": {
            "input": 2000000,
            "output": 8000000,
            "cacheRead": 40000
          },
          "timeOfDay": {
            "utcOffset": "+08:00",
            "basePermille": 500,
            "windows": [
              {
                "weekdays": [
                  1,
                  2,
                  3,
                  4,
                  5
                ],
                "from": "09:00",
                "to": "12:00",
                "permille": 1000
              },
              {
                "weekdays": [
                  1,
                  2,
                  3,
                  4,
                  5
                ],
                "from": "14:00",
                "to": "18:00",
                "permille": 1000
              }
            ]
          },
          "source": {
            "kind": "catalog",
            "sourceId": "deepseek-pricing-page",
            "version": "2026-11-11",
            "note": "中文定价页 https://api-docs.deepseek.com/zh-cn/quick_start/pricing 的人民币价，2026-11-11 访问（研究笔记 docs/research/15 第 8.3 节）；与美元页不是同一个汇率；perMTok 是高峰价，其余时段半价；法定节假日全天空闲，这里表达不了，按高峰估"
          }
        },
        {
          "model": {
            "catalogProvider": "deepseek",
            "modelId": "deepseek-v4-pro"
          },
          "currency": "CNY",
          "perMTok": {
            "input": 9000000,
            "output": 27000000,
            "cacheRead": 300000
          },
          "timeOfDay": {
            "utcOffset": "+08:00",
            "basePermille": 500,
            "windows": [
              {
                "weekdays": [
                  1,
                  2,
                  3,
                  4,
                  5
                ],
                "from": "09:00",
                "to": "12:00",
                "permille": 1000
              },
              {
                "weekdays": [
                  1,
                  2,
                  3,
                  4,
                  5
                ],
                "from": "14:00",
                "to": "18:00",
                "permille": 1000
              }
            ]
          },
          "source": {
            "kind": "catalog",
            "sourceId": "deepseek-pricing-page",
            "version": "2026-11-11",
            "note": "中文定价页 https://api-docs.deepseek.com/zh-cn/quick_start/pricing 的人民币价，2026-11-11 访问（研究笔记 docs/research/15 第 8.3 节）；与美元页不是同一个汇率；perMTok 是高峰价，其余时段半价；法定节假日全天空闲，这里表达不了，按高峰估"
          }
        }
      ],
      "docs": {
        "api": "https://api-docs.deepseek.com/",
        "pricing": "https://api-docs.deepseek.com/quick_start/pricing",
        "models": "https://api-docs.deepseek.com/api/list-models"
      },
      "notes": [
        "地址、模型、能力都抄自 DeepSeek 官方文档（2026-11-11 取），没有实测；以连接测试的结果为准（03 第 7.2、10.1 节）。",
        "看图只有 deepseek-flash；deepseek-v4-pro 不支持看图，Anthropic 写法下它会把图换成文字 [Unsupported Image]（DeepSeek 核实 1.1、2.1）。",
        "输出上限只有 max_tokens 一个字段，取值 1 至 393216；Chat 写法没有 max_completion_tokens（DeepSeek 核实 3.1、3.2）。",
        "Chat 写法带工具时要回传此前所有轮次的 reasoning_content，否则 400，所以推理回传按 all_turns（DeepSeek 核实 4.4）。",
        "开着思考时 tool_choice 只能用 auto 或 none，required 和指定函数返回 400（DeepSeek 核实 6.5）。",
        "deepseek-v4-pro 还提不提供，官方新闻页与更新日志说法相反（DeepSeek 核实 8.5，V-03-10）。"
      ],
      "verified": {
        "at": "2026-11-11",
        "basis": "docs",
        "refs": [
          "docs/research/15-deepseek-api-official-2026-11-11.md",
          "https://api-docs.deepseek.com/quick_start/pricing",
          "https://api-docs.deepseek.com/guides/vision",
          "https://api-docs.deepseek.com/guides/anthropic_api",
          "https://api-docs.deepseek.com/api/create-chat-completion"
        ]
      }
    }
  ]
};
