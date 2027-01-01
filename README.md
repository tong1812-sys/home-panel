# 家用資訊面板

給平板橫放顯示的網頁：時間、天氣、投資、網路狀況。只顯示，不登入，不含任何密鑰。

- `site/`：網頁本體。預設地區與投資項目在 `site/config.json`。
- `tools/fetch_finance.py`：抓投資資料，寫入 `site/data/finance.json`。
- `.github/workflows/publish.yml`：定時更新資料並發布到 GitHub Pages。

這是公開儲存庫，請不要放入帳號、密鑰、持股數量或家中設備狀態。

資料：天氣 [Open-Meteo](https://open-meteo.com/)（CC BY 4.0），投資 Yahoo Finance（可能延遲，僅供參考）。字型 Barlow 採 OFL 授權。
