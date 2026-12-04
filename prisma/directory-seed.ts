/**
 * The church's public groups and departments, as they are on the live site (images left out).
 * The seed only adds ones that are missing, matched by slug or name; it never changes existing ones.
 */
export const groups = [
  {
    slug: 'children',
    name: 'Blessed Generation',
    audience: 'Children and teens',
    tagline: 'Let the little ones come.',
    description: 'A place for children and teens to connect and grow in faith.',
    hue: '40',
    activities: 'Sunday school\nHoliday clubs\nAnnual children’s programme',
    access: 'information-only',
  },
  {
    slug: 'elders-forum',
    name: "Elders' Forum",
    audience: 'Over 65s',
    tagline: 'For Over 65s',
    description:
      'For the elderly in the church to fellowship , have fun and encounrage one another',
    hue: '',
    activities: 'Meets every 2nd Saturday of the Month',
    access: 'open',
  },
  {
    slug: 'womens-ministry',
    name: 'Kingdom Builder',
    audience: 'Women’s fellowship',
    tagline: 'Strong, graceful, rooted in Christ.',
    description:
      'Women encouraging one another through prayer, the Word, and practical support for every season of life.',
    hue: '335',
    activities: 'Prayer & Bible study\nMentoring\nAnnual women’s conference',
    access: 'closed',
    gender: 'FEMALE',
  },
  {
    slug: 'men-fellowship',
    name: "Men's Fellowship",
    audience: 'Men of Oasis of Life',
    tagline: 'Visonary, tenacious and God fearing men',
    description:
      'A gathering of Men in Oasis of Life for spiritual edification, fellowship and support',
    hue: '',
    activities: 'Meets every 1st Saturday of the Month at 11am to 1pm',
    access: 'open',
    allowRota: true,
  },
  {
    slug: 'sports',
    name: 'Oasis of Life Football Club',
    audience: 'Anyone interested in footbal/',
    tagline: 'Fellowship through soccer',
    description: 'The sports group includes football.',
    hue: '140',
    activities:
      'Meets every Saturday by 8am to play football and for fellowship',
    access: 'open',
  },
  {
    slug: 'oasis-of-life-table-tennis-club',
    name: 'Oasis of Life Table Tennis Club',
    audience: 'Anyone interested in Table Tennis',
    tagline: 'Fellowship through Table Tennis',
    description: 'For all lovers of table tennis to play and fellowship',
    hue: '140',
    activities: 'Meets to play Table Tennis',
    access: 'open',
  },
  {
    slug: 'mens-fellowship',
    name: 'Priest of the Lord',
    audience: 'Men’s fellowship',
    tagline: 'Iron sharpens iron.',
    description:
      'A brotherhood of men growing in faith, leadership and responsibility in the home, church and community.',
    hue: '215',
    activities:
      'Monthly breakfast & teaching\nMentorship circles\nCommunity outreach',
    access: 'closed',
    gender: 'MALE',
  },
  {
    slug: 'youth',
    name: 'Real & Righteous',
    audience: 'Youths',
    tagline: 'A generation on fire.',
    description:
      'Young people discovering purpose, building friendships and living out their faith boldly.',
    hue: '265',
    activities: 'Worship nights\nCareer & life skills\nRetreats & game nights',
    access: 'closed',
  },
  {
    slug: 'teens-and-young-adults',
    name: 'Teens and Young Adults',
    audience: '',
    tagline: 'Young people loving Jesus',
    description: 'For teens and Young Adlts of Oasis of Life',
    hue: '',
    activities: 'meets for fellowship',
    access: 'open',
  },
  {
    slug: 'women-fellowship',
    name: 'Women Fellowship',
    audience: 'Women of OOL',
    tagline: 'Virtous, inspirational Women of OOL',
    description:
      'A gathering of women in OOL for encouragement, fellowship, fun and support',
    hue: '',
    activities: 'Meets every 1st Saturday of the month by 3pm to 5pm',
    access: 'open',
    gender: 'FEMALE',
  },
  {
    slug: 'young-couples-forum',
    name: 'Young Couples’ Forum',
    audience: '',
    tagline: 'Joined in the Lord',
    description: 'For just married couples to grow in their union.',
    hue: '',
    activities: 'Conferences\nForums',
    access: 'closed',
  },
];

export const departments = [
  {
    slug: 'children-church-teachers',
    name: 'Children Church Teachers',
    tagline: 'Let the little ones come.',
    description: "Teach the children's sunday school",
    hue: '30',
    activities: [
      'In charge of the kids on Sundays',
      'Organise activities for them',
    ],
  },
  {
    slug: 'choir',
    name: 'Choir (The Saints)',
    tagline: 'Making a joyful noise.',
    description:
      'Leading the congregation into the presence of God through song, instruments and sincere worship.',
    hue: '15',
    activities: [
      'Sunday worship',
      'Special concerts',
      'Vocal & instrument training',
    ],
  },
  {
    slug: 'decoration',
    name: 'Decoration',
    tagline: "Beautifying God's House",
    description:
      'Responsible for decorating the church based on the events/season.',
    hue: null,
    activities: [],
  },
  {
    slug: 'evangelism',
    name: 'Evangelism & Outreach',
    tagline: 'To take as many people with us.',
    description:
      'Taking the good news to Southampton through street evangelism, community service and invitation.',
    hue: '140',
    activities: [
      'Street evangelism',
      'Food bank support',
      'Follow-up & discipleship',
    ],
  },
  {
    slug: 'follow-up',
    name: 'Follow-Up',
    tagline: 'Making sure you are alright',
    description: 'Contact newcomers',
    hue: '205',
    activities: [],
  },
  {
    slug: 'hospitality',
    name: 'Hospitality',
    tagline: 'Heavenly Manna',
    description:
      'Provide refreshments after some services.\nFeed the congregants during special events.',
    hue: '95',
    activities: [],
  },
  {
    slug: 'intercessors',
    name: 'Intercessory and Prayer Team',
    tagline: 'Interceding for others',
    description:
      'The Intercessors Department is the dedicated prayer ministry of a church, standing in the gap through prayer and fasting to support church leadership, congregation members, ministries, and the wider community.',
    hue: null,
    activities: [
      'Spiritual Support: Praying consistently for pastors, elders, ministry leaders, and church vision.',
      "Congregational Care: Lifting members' personal, family, and health prayer requests with confidentiality and compassion.",
      'Service & Event Coverage: Praying before, during, and after Sunday services, outreach events, and seasonal programs.',
      'Local & Global Concerns: Interceding for local neighbourhoods, national life, and global missions.',
    ],
  },
  {
    slug: 'protocol',
    name: 'Protocol & Greeters',
    tagline: 'Welcoming every guest with love.',
    description:
      'The first faces you see — ensuring order, warmth and hospitality at every service and event.',
    hue: '175',
    activities: ['Greeting & welcoming', 'Event protocol', 'Visitor follow-up'],
  },
  {
    slug: 'sanctuary-keepers',
    name: 'Sanctuary Keepers',
    tagline: 'Cleanliness is next to godliness',
    description: 'Church cleaning every Friday',
    hue: '95',
    activities: [],
  },
  {
    slug: 'social-media',
    name: 'Social Media',
    tagline: 'Faith on your FYP',
    description:
      'Responsible for websites, Facebook pages, Twitter, Instagram, TikTok etc',
    hue: '335',
    activities: [],
  },
  {
    slug: 'sunday-school',
    name: 'Sunday School',
    tagline: 'Pure doctrine',
    description: 'Lead Sunday school sessions',
    hue: '205',
    activities: [],
  },
  {
    slug: 'technical-media',
    name: 'Technical Media',
    tagline: 'Bringing the service to you',
    description:
      'Audio and video production for every service.\nOnline streaming',
    hue: '335',
    activities: [],
  },
  {
    slug: 'ushers-protocol',
    name: 'Ushering Department',
    tagline: 'Welcoming every guest with love.',
    description:
      'The first faces you see — ensuring order, warmth and hospitality at every service and event.',
    hue: '175',
    activities: ['Greeting & seating', 'Event protocol', 'Visitor follow-up'],
  },
];
