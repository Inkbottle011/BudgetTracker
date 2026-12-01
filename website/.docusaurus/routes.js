import React from 'react';
import ComponentCreator from '@docusaurus/ComponentCreator';

export default [
  {
    path: '/BudgetTracker/docs',
    component: ComponentCreator('/BudgetTracker/docs', 'ffa'),
    routes: [
      {
        path: '/BudgetTracker/docs',
        component: ComponentCreator('/BudgetTracker/docs', 'bbb'),
        routes: [
          {
            path: '/BudgetTracker/docs',
            component: ComponentCreator('/BudgetTracker/docs', 'fd9'),
            routes: [
              {
                path: '/BudgetTracker/docs/developers/architecture',
                component: ComponentCreator('/BudgetTracker/docs/developers/architecture', '7f1'),
                exact: true,
                sidebar: "developers"
              },
              {
                path: '/BudgetTracker/docs/developers/contributing',
                component: ComponentCreator('/BudgetTracker/docs/developers/contributing', '202'),
                exact: true,
                sidebar: "developers"
              },
              {
                path: '/BudgetTracker/docs/developers/deploying',
                component: ComponentCreator('/BudgetTracker/docs/developers/deploying', 'ac2'),
                exact: true,
                sidebar: "developers"
              },
              {
                path: '/BudgetTracker/docs/developers/design',
                component: ComponentCreator('/BudgetTracker/docs/developers/design', '125'),
                exact: true,
                sidebar: "developers"
              },
              {
                path: '/BudgetTracker/docs/developers/linking-banks',
                component: ComponentCreator('/BudgetTracker/docs/developers/linking-banks', '106'),
                exact: true,
                sidebar: "developers"
              },
              {
                path: '/BudgetTracker/docs/developers/setup',
                component: ComponentCreator('/BudgetTracker/docs/developers/setup', '7b7'),
                exact: true,
                sidebar: "developers"
              },
              {
                path: '/BudgetTracker/docs/developers/testing',
                component: ComponentCreator('/BudgetTracker/docs/developers/testing', '199'),
                exact: true,
                sidebar: "developers"
              },
              {
                path: '/BudgetTracker/docs/guide/budget',
                component: ComponentCreator('/BudgetTracker/docs/guide/budget', '14a'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/dashboard',
                component: ComponentCreator('/BudgetTracker/docs/guide/dashboard', '146'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/getting-started',
                component: ComponentCreator('/BudgetTracker/docs/guide/getting-started', 'cc0'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/linking-a-bank',
                component: ComponentCreator('/BudgetTracker/docs/guide/linking-a-bank', '91a'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/privacy-and-security',
                component: ComponentCreator('/BudgetTracker/docs/guide/privacy-and-security', 'fc0'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/settings',
                component: ComponentCreator('/BudgetTracker/docs/guide/settings', 'd22'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/splitting-expenses',
                component: ComponentCreator('/BudgetTracker/docs/guide/splitting-expenses', '6fc'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/subscriptions',
                component: ComponentCreator('/BudgetTracker/docs/guide/subscriptions', '3e6'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/transactions',
                component: ComponentCreator('/BudgetTracker/docs/guide/transactions', '596'),
                exact: true,
                sidebar: "guide"
              },
              {
                path: '/BudgetTracker/docs/guide/troubleshooting',
                component: ComponentCreator('/BudgetTracker/docs/guide/troubleshooting', '74b'),
                exact: true,
                sidebar: "guide"
              }
            ]
          }
        ]
      }
    ]
  },
  {
    path: '/BudgetTracker/',
    component: ComponentCreator('/BudgetTracker/', '272'),
    exact: true
  },
  {
    path: '*',
    component: ComponentCreator('*'),
  },
];
