#!/usr/bin/env node

/**
 * Hunter.io URL Info Extractor Tool
 * ---------------------------------
 * Usage: node tool.js input.xlsx output.xlsx
 */
import 'dotenv/config.js';
import {getListData} from '../repository/hunter.js'
import puppeteer from 'puppeteer';
import XLSX from 'xlsx';
import fs from 'fs';
import CompanyModel from '../model/companyModal.js'

const HUNTER_API_KEY = process.env.HUNTER_API_KEY;
console.log('HUNTER_API_KEY',HUNTER_API_KEY);

if (!HUNTER_API_KEY || HUNTER_API_KEY === 'YOUR_HUNTER_API_KEY') {
  process.exit(1);
}

const inputFile = process.argv[2];
const outputFile = process.argv[3] || 'example_output.xlsx';
const templateFile = './example_output.xlsx';

if (!inputFile) {
  process.exit(1);
}

async function main() {
  const results = [];
  const inputFile = process.argv[2];
  if (!fs.existsSync(inputFile)) {
    process.exit(1);
  }

  const workbook = XLSX.readFile(inputFile);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const urls = XLSX.utils.sheet_to_json(sheet).map(row => row.url || row.URL || row.link);
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--ignore-certificate-errors'],
  });
  const page = await browser.newPage();
  for (const url of urls) {
    if (!url) continue;
    let formattedUrl = url.trim();
    if (!/^https?:\/\//i.test(formattedUrl)) {
      formattedUrl = 'https://' + formattedUrl;
    }
    try {
      await page.goto(formattedUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const domain = new URL(page.url()).hostname.replace('www.', '');
      const data = await getListData({domain: domain,api_key:HUNTER_API_KEY });
      if(data.data){    
         const dataHunter = new CompanyModel(data.data);
         results.push({
          ...dataHunter.toSimpleObject()
        });
      } 
    } catch (err) {
      console.log(`⚠️ Lỗi với URL: ${formattedUrl} → ${err.message}`);
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  await browser.close();
  // Dùng template có sẵn (template.xlsx)
  const outputSheet = XLSX.utils.json_to_sheet(results);
  const outputWB = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(outputWB, outputSheet, 'Result');
  XLSX.writeFile(outputWB, 'example_output.xlsx');

  console.log('✅ Đã lưu kết quả vào output.xlsx');;
}

main();
