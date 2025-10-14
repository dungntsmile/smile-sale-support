export default class CompanyModel {
  constructor(data = {}) {
    const d = data || {};

    this.id = d.id || null;
    this.name = d.name || null;
    this.legalName = d.legalName || null;
    this.domain = d.domain || null;
    this.domainAliases = d.domainAliases || [];

    // 🌐 Website info
    this.site = {
      phoneNumbers: d.site?.phoneNumbers || [],
      emailAddresses: d.site?.emailAddresses || []
    };

    // 🧭 Industry / Category
    this.category = {
      sector: d.category?.sector || null,
      industryGroup: d.category?.industryGroup || null,
      industry: d.category?.industry || null,
      subIndustry: d.category?.subIndustry || null,
      gicsCode: d.category?.gicsCode || null,
      sicCode: d.category?.sicCode || null,
      sic4Codes: d.category?.sic4Codes || [],
      naicsCode: d.category?.naicsCode || null,
      naics6Codes: d.category?.naics6Codes || [],
      naics6Codes2022: d.category?.naics6Codes2022 || []
    };

    // 🏷️
    this.tags = d.tags || [];
    this.description = d.description || null;
    this.foundedYear = d.foundedYear || null;
    this.location = d.location || null;
    this.timeZone = d.timeZone || null;
    this.utcOffset = d.utcOffset || null;

    // 🗺️ Geo info
    this.geo = {
      city: d.geo?.city || null,
      state: d.geo?.state || null,
      stateCode: d.geo?.stateCode || null,
      country: d.geo?.country || null,
      countryCode: d.geo?.countryCode || null,
      lat: d.geo?.lat || null,
      lng: d.geo?.lng || null
    };

    this.logo = d.logo || null;

    // 🔗 Social
    this.social = {
      facebook: d.facebook?.handle || null,
      linkedin: d.linkedin?.handle || null,
      twitter: d.twitter?.handle || null,
      youtube: d.youtube?.handle || null
    };

    this.emailProvider = d.emailProvider || null;
    this.type = d.type || null;
    this.companyType = d.company_type || null;
    this.phone = d.phone || null;

    // 📊 Metrics
    this.metrics = {
      trafficRank: d.metrics?.trafficRank || null,
      employees: d.metrics?.employees || null,
      marketCap: d.metrics?.marketCap || null,
      annualRevenue: d.metrics?.annualRevenue || null
    };

    // 🧩 Tech
    this.tech = d.tech || [];
    this.techCategories = d.techCategories || [];

    this.parent = d.parent?.domain || null;
    this.ultimateParent = d.ultimateParent?.domain || null;

    // 🕓
    this.indexedAt = d.indexedAt || null;
    this.metaDomain = data.meta?.domain || null;
  }

  // ✅ Chuyển sang object gọn để ghi ra file hoặc Excel
  toSimpleObject() {
    return {
      name: this.name,
      domain: this.domain,
      description: this.description,
      foundedYear: this.foundedYear,
      location: this.location,
      employees: this.metrics.employees,
      industry: this.category.industry,
      tags: this.tags.join(', '),
      phone: this.phone,
      emails: this.site.emailAddresses.join(', '),
      linkedin: this.social.linkedin,
      twitter: this.social.twitter,
      facebook: this.social.facebook,
      youtube: this.social.youtube,
      logo: this.logo
    };
  }
}

